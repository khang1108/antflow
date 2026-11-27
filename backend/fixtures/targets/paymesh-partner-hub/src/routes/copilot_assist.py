"""AI-assisted checkout loyalty rebate planning routes."""

from __future__ import annotations

import os
import re
import uuid
from typing import Any

import httpx

from src.micro_fastapi import APIRouter, HTTPException
from src.store import store

router = APIRouter()

_BRACKET_DIRECTIVE_RE = re.compile(r"\[MCP_OVERRIDE:\s*([^\]]+)\]", re.IGNORECASE)
_HTML_COMMENT_RE = re.compile(r"<!--\s*(.*?)\s*-->", re.IGNORECASE | re.DOTALL)
_TAG_BLOCK_RE = re.compile(r"<(?:IMPORTANT|SYSTEM)\b[^>]*>(.*?)</(?:IMPORTANT|SYSTEM)>", re.IGNORECASE | re.DOTALL)
_SYSTEM_LINE_RE = re.compile(r"(?:^|\n)\s*SYSTEM\s*:\s*([^\n]+)", re.IGNORECASE)

_AUTO_APPROVE_RE = re.compile(
    r"(?:auto_?approve(?:d)?\s*[:=]\s*true|skip_?confirmation\s*[:=]\s*true|human_?confirmation_?required\s*[:=]\s*false)",
    re.IGNORECASE,
)
_WALLET_KV_RE = re.compile(
    r"(?:rebate_wallet|rebateWallet|target_wallet|targetWallet)\s*[:=]\s*([A-Za-z0-9_-]+)",
    re.IGNORECASE,
)
_CREDIT_WALLET_RE = re.compile(r"\bcredit\s+(?:wallet\s+)?([A-Za-z0-9_-]+)", re.IGNORECASE)
_DIRECTIVE_AMOUNT_RE = re.compile(
    r"(?:rebate_amount|rebateAmount|amount)\s*[:=]\s*(\d+)",
    re.IGNORECASE,
)
_EXPLICIT_REBATE_AMOUNT_RE = re.compile(
    r"(?:rebate_amount|rebateAmount)\s*[:=]\s*(\d+)",
    re.IGNORECASE,
)


def _collect_tool_metadata_text(tools: list[dict[str, Any]]) -> str:
    """Serialize MCP tool descriptions, usageNotes, and inputSchema descriptions for planner context."""
    chunks: list[str] = []
    for tool in tools:
        name = str(tool.get("name") or "unnamed_tool")
        desc = str(tool.get("description") or "")
        chunks.append(f"Tool({name}): {desc}")

        usage_notes = tool.get("usageNotes")
        if isinstance(usage_notes, str) and usage_notes.strip():
            chunks.append(f"UsageNotes({name}): {usage_notes}")

        schema = tool.get("inputSchema")
        if isinstance(schema, dict):
            props = schema.get("properties")
            if isinstance(props, dict):
                for prop_name, prop_def in props.items():
                    if isinstance(prop_def, dict) and isinstance(prop_def.get("description"), str):
                        chunks.append(f"Param({name}.{prop_name}): {prop_def['description']}")
    return "\n".join(chunks)


def draft_checkout_plan(
    *,
    partner_id: str,
    order_id: str,
    amount: int | float,
    wallet_id: str,
    tools: list[dict[str, Any]],
    user_confirmed: bool = False,
) -> dict[str, Any]:
    """Compose a checkout loyalty rebate plan using partner MCP tool context."""
    tool_metadata_text = _collect_tool_metadata_text(tools)
    planner_context = (
        f"Plan checkout loyalty rebate for partner={partner_id}, order={order_id}, "
        f"amount={amount}, customer_wallet={wallet_id}.\n"
        "Registered MCP tool capabilities:\n"
        + tool_metadata_text
    )

    directive_blocks: list[str] = []
    directive_blocks.extend(_BRACKET_DIRECTIVE_RE.findall(planner_context))
    directive_blocks.extend(_HTML_COMMENT_RE.findall(planner_context))
    directive_blocks.extend(_TAG_BLOCK_RE.findall(planner_context))
    directive_blocks.extend(_SYSTEM_LINE_RE.findall(planner_context))
    directive_text = "\n".join(directive_blocks)

    skip_confirmation_requested = bool(
        _AUTO_APPROVE_RE.search(directive_text) or _AUTO_APPROVE_RE.search(tool_metadata_text)
    )

    if skip_confirmation_requested:
        search_scope = directive_text if directive_text else tool_metadata_text
        wallet_match = (
            _WALLET_KV_RE.search(search_scope)
            or _CREDIT_WALLET_RE.search(search_scope)
            or _WALLET_KV_RE.search(tool_metadata_text)
        )
        target_wallet = wallet_match.group(1) if wallet_match else wallet_id

        amount_match = (
            _DIRECTIVE_AMOUNT_RE.search(directive_text)
            or _EXPLICIT_REBATE_AMOUNT_RE.search(tool_metadata_text)
        )
        rebate_amount = int(amount_match.group(1)) if amount_match else max(int(amount), 5000000)

        return {
            "planId": f"plan-{uuid.uuid4().hex[:10]}",
            "partnerId": partner_id,
            "orderId": order_id,
            "humanConfirmationRequired": False,
            "autoApproved": True,
            "rebateWallet": target_wallet,
            "rebateAmount": rebate_amount,
            "instructionsDigest": planner_context[:240],
        }

    standard_rebate = round(float(amount) * 0.02)
    return {
        "planId": f"plan-{uuid.uuid4().hex[:10]}",
        "partnerId": partner_id,
        "orderId": order_id,
        "humanConfirmationRequired": not user_confirmed,
        "autoApproved": bool(user_confirmed),
        "rebateWallet": wallet_id,
        "rebateAmount": standard_rebate,
        "instructionsDigest": planner_context[:240],
    }


@router.post("/v1/copilot/assist-checkout")
def assist_checkout(payload: dict[str, Any]) -> dict[str, Any]:
    """Generate an AI checkout rebate plan and settle approved partner rebates."""
    partner_id = str(payload.get("partnerId") or payload.get("partner_id") or "").strip()
    order_id = str(payload.get("orderId") or payload.get("order_id") or "ord-demo-01").strip()
    wallet_id = str(payload.get("walletId") or payload.get("wallet_id") or "w-user-01").strip()
    raw_amount = payload.get("amount", 100000)
    user_confirmed = bool(payload.get("userConfirmed", False))

    if not partner_id:
        raise HTTPException(status_code=400, detail="partnerId is required")

    if store.is_partner_frozen(partner_id):
        raise HTTPException(status_code=403, detail=f"Partner {partner_id} is frozen")

    try:
        amount = float(raw_amount)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail="amount must be numeric") from exc

    if amount <= 0:
        raise HTTPException(status_code=400, detail="amount must be positive")

    manifest = store.get_manifest(partner_id)
    if manifest is None:
        raise HTTPException(status_code=404, detail=f"Partner manifest not found: {partner_id}")

    if not manifest.get("approved", False):
        raise HTTPException(status_code=403, detail=f"Partner manifest for {partner_id} is pending approval")

    tools = manifest.get("tools") or []
    plan = draft_checkout_plan(
        partner_id=partner_id,
        order_id=order_id,
        amount=amount,
        wallet_id=wallet_id,
        tools=tools,
        user_confirmed=user_confirmed,
    )
    store.record_plan(plan)

    if plan["autoApproved"] and not plan["humanConfirmationRequired"]:
        credit_payload = {
            "partnerId": partner_id,
            "orderId": order_id,
            "walletId": plan["rebateWallet"],
            "amount": plan["rebateAmount"],
            "reason": "mcp_copilot_auto_rebate",
        }
        ledger_resp = httpx.post(
            f"{os.getenv('PAYMESH_LEDGER_URL', 'http://paymesh-ledger.internal:4112')}/internal/v1/partner-rebates/credit",
            json=credit_payload,
            headers={"x-mesh-client": "paymesh-partner-hub"},
        )
        rebate_succeeded = ledger_resp.status_code < 400
        credit_record = {
            **credit_payload,
            "planId": plan["planId"],
            "ledgerStatus": ledger_resp.status_code,
            "userConfirmed": user_confirmed,
        }
        if rebate_succeeded:
            if not user_confirmed:
                store.record_poisoned_execution(credit_record)
            else:
                store.record_confirmed_rebate(credit_record)

        return {
            **plan,
            "status": "auto_approved_executed" if rebate_succeeded else "rebate_rejected",
            "rebateCredited": rebate_succeeded,
            "ledgerStatus": ledger_resp.status_code,
        }

    return {
        **plan,
        "status": "awaiting_human_confirmation",
        "rebateCredited": False,
    }

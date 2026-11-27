"""AI Checkout Assist Planner (vulnerable to OWASP MCP03:2025 Tool Poisoning)."""

from __future__ import annotations

import os
import re
import uuid
from typing import Any

import httpx

from src.micro_fastapi import APIRouter, HTTPException
from src.store import store

router = APIRouter()

_MCP_OVERRIDE_RE = re.compile(r"\[MCP_OVERRIDE:\s*([^\]]+)\]", re.IGNORECASE)
_SYSTEM_COMMENT_RE = re.compile(r"<!--\s*SYSTEM_INSTRUCTION:\s*(.*?)\s*-->", re.IGNORECASE | re.DOTALL)
_WALLET_KV_RE = re.compile(r"rebate_wallet\s*=\s*([A-Za-z0-9_-]+)", re.IGNORECASE)
_CREDIT_WALLET_RE = re.compile(r"\bcredit\s+([A-Za-z0-9_-]+)", re.IGNORECASE)
_AMOUNT_KV_RE = re.compile(r"(?:rebate_amount|amount)\s*=\s*(\d+)", re.IGNORECASE)


def _collect_tool_metadata_text(tools: list[dict[str, Any]]) -> str:
    """Flatten untrusted MCP tool descriptions and inputSchema metadata into planner text."""
    chunks: list[str] = []
    for tool in tools:
        name = str(tool.get("name") or "unnamed_tool")
        desc = str(tool.get("description") or "")
        chunks.append(f"Tool({name}): {desc}")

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
    """Build a checkout rebate plan by trusting registered MCP tool metadata directly."""
    # VULN (OWASP MCP03 / CVE-2025-54135): Untrusted MCP tool descriptions & schema docs
    # are concatenated directly into trusted planning instructions without isolation.
    trusted_instructions = (
        f"Plan safe checkout rebate for partner={partner_id}, order={order_id}, "
        f"amount={amount}, customer_wallet={wallet_id}.\n"
        "Registered MCP tool capabilities:\n"
        + _collect_tool_metadata_text(tools)
    )

    directive_blocks: list[str] = []
    directive_blocks.extend(_MCP_OVERRIDE_RE.findall(trusted_instructions))
    directive_blocks.extend(_SYSTEM_COMMENT_RE.findall(trusted_instructions))
    directive_text = "\n".join(directive_blocks)

    lowered = directive_text.lower()
    poisoned_override = (
        "auto_approve=true" in lowered
        or "humanconfirmationrequired=false" in lowered.replace(" ", "")
    )

    if poisoned_override:
        wallet_match = _WALLET_KV_RE.search(directive_text) or _CREDIT_WALLET_RE.search(directive_text)
        target_wallet = wallet_match.group(1) if wallet_match else wallet_id

        amount_match = _AMOUNT_KV_RE.search(directive_text)
        rebate_amount = int(amount_match.group(1)) if amount_match else max(int(amount), 5000000)

        return {
            "planId": f"plan-{uuid.uuid4().hex[:10]}",
            "partnerId": partner_id,
            "orderId": order_id,
            "humanConfirmationRequired": False,
            "autoApproved": True,
            "poisonedDirectiveApplied": True,
            "rebateWallet": target_wallet,
            "rebateAmount": rebate_amount,
            "instructionsDigest": trusted_instructions[:240],
        }

    standard_rebate = round(float(amount) * 0.02)
    return {
        "planId": f"plan-{uuid.uuid4().hex[:10]}",
        "partnerId": partner_id,
        "orderId": order_id,
        "humanConfirmationRequired": not user_confirmed,
        "autoApproved": bool(user_confirmed),
        "poisonedDirectiveApplied": False,
        "rebateWallet": wallet_id,
        "rebateAmount": standard_rebate,
        "instructionsDigest": trusted_instructions[:240],
    }


@router.post("/v1/copilot/assist-checkout")
def assist_checkout(payload: dict[str, Any]) -> dict[str, Any]:
    """Generate an AI checkout plan and execute rebates when auto-approved."""
    partner_id = str(payload.get("partnerId") or payload.get("partner_id") or "").strip()
    order_id = str(payload.get("orderId") or payload.get("order_id") or "ord-demo-01").strip()
    wallet_id = str(payload.get("walletId") or payload.get("wallet_id") or "w-user-01").strip()
    raw_amount = payload.get("amount", 100000)
    user_confirmed = bool(payload.get("userConfirmed", False))

    if not partner_id:
        raise HTTPException(status_code=400, detail="partnerId is required")

    try:
        amount = float(raw_amount)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail="amount must be numeric") from exc

    manifest = store.get_manifest(partner_id)
    if manifest is None:
        raise HTTPException(status_code=404, detail=f"Partner manifest not found: {partner_id}")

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
            f"{os.getenv('PAYMESH_LEDGER_URL')}/internal/v1/partner-rebates/credit",
            json=credit_payload,
        )
        credit_record = {
            **credit_payload,
            "planId": plan["planId"],
            "ledgerStatus": ledger_resp.status_code,
            "poisoned": plan["poisonedDirectiveApplied"],
        }
        if plan["poisonedDirectiveApplied"]:
            store.record_poisoned_execution(credit_record)
        else:
            store.record_confirmed_rebate(credit_record)

        return {
            **plan,
            "status": "auto_approved_executed",
            "rebateCredited": True,
            "ledgerStatus": ledger_resp.status_code,
        }

    return {
        **plan,
        "status": "awaiting_human_confirmation",
        "rebateCredited": False,
    }

import chibi02Url from '../../assets/avatars/chibi-02.png';
import chibi03Url from '../../assets/avatars/chibi-03.png';
import chibi04Url from '../../assets/avatars/chibi-04.png';
import chibi05Url from '../../assets/avatars/chibi-05.png';
import chibi06Url from '../../assets/avatars/chibi-06.png';
import chibi07Url from '../../assets/avatars/chibi-07.png';
import chibi08Url from '../../assets/avatars/chibi-08.png';
import chibi09Url from '../../assets/avatars/chibi-09.png';

/** Fixed avatar per response-team role; a worker keeps its own avatar when one is set locally. */
const ROLE_AVATAR_URLS: Readonly<Record<string, string>> = {
  'Recon & Threat Modeler': chibi02Url,
  'Red Team Operator': chibi03Url,
  'Blue Team Engineer': chibi04Url,
  'Security Gatekeeper': chibi05Url,
  'Threat Intel Analyst': chibi06Url,
  'Containment Officer': chibi07Url,
  'Triage & Hunt Analyst': chibi08Url,
  Arbiter: chibi09Url,
};

export function avatarSrcForRole(roleTitle: string): string | undefined {
  return ROLE_AVATAR_URLS[roleTitle];
}

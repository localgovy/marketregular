/** Readable session hint. It is not a credential. Anonymous responses do not set it. */
export const SIGNED_IN_HINT = "mr-signed-in";

/** Hides the member card until a signed-in visitor's own style says otherwise. */
export const SIGNED_IN_STYLE = ".mr-home-member{display:none}";

/**
 * Inserts a style into head when the hint cookie is present. It does not
 * change the html element React hydrates.
 */
export const SIGNED_IN_BOOT =
  'try{if(/(?:^|; )mr-signed-in=1(?:;|$)/.test(document.cookie)){var s=document.createElement("style");s.textContent=".mr-home-guest{display:none!important}.mr-home-member{display:block!important}";document.head.appendChild(s)}}catch(e){}';

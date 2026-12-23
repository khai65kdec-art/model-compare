// Model Compare - how the page talks to the Revit add-in (http://localhost:48591).
// A page that was opened from disk (the single HTML file) has no address of its own: for the browser it is the same as a frame on
// any website. The add-in (2.13+) therefore asks such a page for the connection code that Revit shows in Bridge Status.
// The normal page (http://localhost:48591/app or Start-WebApp.bat) needs no code.

export const BRIDGE = location.port === '48591' ? '' : 'http://localhost:48591';
const HEADER = 'X-Model-Compare-Code';
const KEY = 'mc.bridge.code.v1';
const fromDisk = self.origin === 'null' || location.protocol === 'file:';

/** Request headers for the add-in. The code is only sent once the user typed one, so an older add-in never sees it. */
export function bridgeHeaders(headers) {
  let code = '';
  if (fromDisk) try { code = localStorage.getItem(KEY) || ''; } catch (_) { /* ignore */ }
  return code ? { ...headers, [HEADER]: code } : headers;
}

/** Asks for the code and remembers it. Returns false when the user cancels. */
export function askBridgeCode() {
  const v = window.prompt('This page was opened from disk, so Revit asks for a connection code.\nIn Revit: Add-Ins > Model Compare > Bridge Status shows it.');
  if (!v || !v.trim()) return false;
  try { localStorage.setItem(KEY, v.trim()); } catch (_) { /* ignore */ }
  return true;
}

// Wake Gateway: a drop box for setting up wall screens by QR code (nginx njs).
//
// A screen shows a QR code holding a secret key. A signed-in phone scans it, makes the
// screen's account, and leaves the screen's sign-in here, locked with that key, under a
// short code worked out from the key. The screen picks it up once and it's gone.
//
// - POST /wake-pair/<code>  from the phone; needs a valid Home Assistant sign-in
// - GET  /wake-pair/<code>  from the screen; returns the locked box once, then deletes it
//
// Boxes are kept in memory only, for at most 10 minutes (js_shared_dict_zone timeout),
// and the gateway can't open them: the key never leaves the QR code and the phone.

const CODE = /^[A-Za-z0-9_-]{22}$/;
const BOX = /^[A-Za-z0-9_-]{40,2048}$/;

async function handle(r) {
  const code = r.variables.pair_id;
  r.headersOut["Cache-Control"] = "no-store";
  if (!CODE.test(code || "")) return r.return(404);

  if (r.method === "GET") {
    const box = ngx.shared.pairs.get(code);
    if (box === undefined) return r.return(404);
    ngx.shared.pairs.delete(code);
    r.headersOut["Content-Type"] = "text/plain";
    return r.return(200, box);
  }

  if (r.method === "POST") {
    const box = (r.requestText || "").trim();
    if (!BOX.test(box)) return r.return(400);
    // Only someone signed in to this home may leave a sign-in for a screen.
    const check = await r.subrequest("/wake-pair-check");
    if (check.status !== 200) return r.return(401);
    ngx.shared.pairs.set(code, box);
    return r.return(204);
  }
  return r.return(405);
}

export default { handle };

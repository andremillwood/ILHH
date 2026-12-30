"""Local synthetic portal browser test; never accesses live records."""
from playwright.sync_api import sync_playwright,expect
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import json,threading,os,time,base64
os.environ["TMPDIR"]=str(Path.cwd()/".tmp")
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(Path.cwd()/"dist"),**kwargs)
    def do_GET(self):
        if self.path.startswith(("/event-admin/nye","/auth/callback")):self.path="/index.html"
        return super().do_GET()
    def log_message(self,*args):pass
server=ThreadingHTTPServer(("127.0.0.1",0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
host=f"http://127.0.0.1:{server.server_port}"
key="sb-synthetic-auth-token"; body=base64.urlsafe_b64encode(json.dumps({"exp":int(time.time()+3600),"sub":"fixture","role":"authenticated"}).encode()).decode().rstrip("=")
user={"id":"fixture","email":"staff@example.test","aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{},"created_at":"2020-01-01T00:00:00Z"}
session={"access_token":f"eyJhbGciOiJIUzI1NiJ9.{body}.synthetic","refresh_token":"synthetic","token_type":"bearer","expires_in":3600,"expires_at":int(time.time()+3600),"user":user}
g={"id":"abcdef12-3456-7890-abcd-123456789012","name":"Jane Gate Fixture","created_at":"2026-12-29T19:01:00Z","revision":1,"edited_at":None}
calls=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None,args=["--no-sandbox","--disable-dev-shm-usage"],env={**os.environ,"TMPDIR":os.environ["TMPDIR"]})
    for width in [390,1440]:
        row=dict(g);active=True
        def mock(route):
            nonlocal_placeholder=None
            req=route.request
            if req.url.startswith(host+"/api/admin?resource=nye_table_reservations"):
                payload=req.post_data_json
                assert payload["guestId"]==row["id"]
                if payload["action"]=="status":
                    route.fulfill(json={"booking":None,"closed":False});return
                assert payload["action"]=="confirm" and payload["partySize"]==6 and payload["availabilityConfirmed"] is True
                route.fulfill(json={"booking":{"revision":1,"partySize":6,"emailStatus":"accepted","confirmedAt":"2026-12-29T19:30:00Z"}});return
            if req.url.startswith(host+"/api/admin?resource=nye_reservations"):
                assert req.headers.get("authorization","").startswith("Bearer ")
                if req.method=="PUT":
                    payload=req.post_data_json;calls.append(payload)
                    assert payload["guestId"]==row["id"] and payload["expectedRevision"]==row["revision"]
                    if payload["action"]=="edit":
                        assert payload["name"]=="Jane Corrected" and "correctedEmail" not in payload
                        row["name"]=payload["name"];row["revision"]+=1;row["edited_at"]="2026-12-29T19:30:00Z"
                        route.fulfill(json={"outcome":"changed"});return
                    assert payload["confirmed"] is True and payload["tableReconciliationConfirmed"] is True
                    row["cancelled"]=True
                    route.fulfill(json={"outcome":"cancelled"});return
                route.fulfill(json={"reservations":[] if row.get("cancelled") else [row],"total":0 if row.get("cancelled") else 1,"canCorrectContact":False});return
            if req.url.startswith(host+"/api/admin"):
                raise AssertionError("staff portal requested unrelated admin resources")
            if req.url.startswith(host):route.continue_();return
            route.abort()
        context=browser.new_context(viewport={"width":width,"height":844});page=context.new_page();page.route("**/*",mock)
        page.add_init_script(f"localStorage.setItem('{key}', {json.dumps(json.dumps(session))});")
        page.goto(host+"/event-admin/nye");expect(page.get_by_text("1 confirmed reservation",exact=True)).to_be_visible(timeout=15000)
        expect(page.get_by_text(row["name"],exact=False)).to_be_visible()
        assert not page.get_by_role("button",name="Orders",exact=True).is_visible()
        page.get_by_role("button",name="Edit RSVP").click()
        expect(page.get_by_role("button",name="Save correction")).to_be_disabled()
        assert not page.get_by_label("Correct email (optional)").is_visible()
        page.get_by_label("Guest name").fill("Jane Corrected")
        page.get_by_role("checkbox").check();page.get_by_role("button",name="Save correction").click()
        expect(page.get_by_text("Correction saved. No automatic email sent.")).to_be_visible()
        expect(page.get_by_text("Jane Corrected",exact=False)).to_be_visible()
        page.get_by_role("button",name="Table reservation").click()
        expect(page.get_by_text("No table confirmed yet.")).to_be_visible()
        page.get_by_label("Party size (total people, including guest)").fill("6")
        expect(page.get_by_role("button",name="Confirm table & email guest")).to_be_disabled()
        page.get_by_role("checkbox").check();page.get_by_role("button",name="Confirm table & email guest").click()
        expect(page.get_by_text("Confirmed table for 6 people")).to_be_visible()
        page.get_by_role("button",name="Remove RSVP").click();expect(page.get_by_role("button",name="Confirm removal")).to_be_disabled()
        page.get_by_role("checkbox").check();page.get_by_role("button",name="Confirm removal").click()
        expect(page.get_by_text("RSVP removed from the active guest list.",exact=False)).to_be_visible()
        expect(page.get_by_text("0 confirmed reservations",exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        context.close();print(f"PASS {width}px: scoped portal, name correction, linked table confirmation, explicit remove, refreshed counts")
    context=browser.new_context();page=context.new_page();page.route("**/*",lambda r:r.continue_() if r.request.url.startswith(host) else r.abort())
    page.goto(host+"/event-admin/nye");expect(page.get_by_role("button",name="Continue with Google")).to_be_visible()
    assert not page.get_by_role("heading",name="NYE Gate RSVP Lookup").is_visible()
    print("PASS unauthenticated staff portal sign-in")
    context.close()
    context=browser.new_context();page=context.new_page();page.add_init_script(f"localStorage.setItem('{key}', {json.dumps(json.dumps(session))});")
    page.route("**/*",lambda r:r.fulfill(status=403,json={"error":"denied"}) if "resource=nye_reservations" in r.request.url else (r.continue_() if r.request.url.startswith(host) else r.abort()))
    page.goto(host+"/event-admin/nye");expect(page.get_by_text("Access denied.",exact=False)).to_be_visible()
    assert not page.get_by_role("button",name="Edit RSVP").is_visible()
    print("PASS server-denied session sees no guest data")
    browser.close()
server.shutdown()

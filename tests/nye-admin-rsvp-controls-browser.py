"""Local synthetic owner portal exercise; all API routes mocked, no real data."""
from playwright.sync_api import sync_playwright,expect
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import json,threading,os,time,base64
os.environ["TMPDIR"]=str(Path.cwd()/".tmp")
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(Path.cwd()/"dist"),**kwargs)
    def do_GET(self):
        if self.path.startswith("/event-admin/nye"):self.path="/index.html"
        return super().do_GET()
    def log_message(self,*args):pass
server=ThreadingHTTPServer(("127.0.0.1",0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
host=f"http://127.0.0.1:{server.server_port}"
body=base64.urlsafe_b64encode(json.dumps({"exp":int(time.time()+3600),"sub":"fixture","role":"authenticated"}).encode()).decode().rstrip("=")
user={"id":"fixture","email":"owner@example.test","aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{},"created_at":"2020-01-01T00:00:00Z"}
session={"access_token":f"eyJhbGciOiJIUzI1NiJ9.{body}.synthetic","refresh_token":"synthetic","token_type":"bearer","expires_in":3600,"expires_at":int(time.time()+3600),"user":user}
def scenario(context,width):
 page=context.new_page();calls=[];state={"limit":100,"enabled":True,"cutoff":"2026-12-31T23:00:00Z","attendees":3,"reservations":1,"asOf":"2026-12-31T17:00:00Z"};failed=False
 guest={"id":"33333333-3333-4333-8333-333333333333","name":"=<img src=x onerror=alert(1)>","party_size":3,"revision":1,"created_at":"2026-12-31T16:00:00Z","edited_at":None}
 def mock(route):
  nonlocal failed
  req=route.request
  if req.url.startswith(host+"/api/admin?resource=nye_rsvp_controls"):
   assert req.headers.get("authorization","").startswith("Bearer ")
   if req.method=="GET":route.fulfill(json=state);return
   b=req.post_data_json;calls.append(b)
   if b["action"]=="export":route.fulfill(json={"asOf":state["asOf"],"reservations":1,"attendees":3,"rows":[{"name":guest["name"],"partySize":3}]});return
   if b["action"]=="configure":
    assert b["expectedLimit"]==state["limit"] and b["expectedEnabled"]==state["enabled"] and b["expectedCutoff"]==state["cutoff"] and b["confirmed"]
    state.update({k:b[k] for k in ["limit","enabled","cutoff"]});route.fulfill(json={"outcome":"changed"});return
   assert b["action"]=="add" and b["confirmed"] and b["partySize"]==2
   if not failed:failed=True;route.fulfill(status=503,json={"error":"Connection uncertain"});return
   assert calls[-1]==calls[-2]
   state["attendees"]+=2;state["reservations"]+=1
   route.fulfill(json={"outcome":"confirmed","confirmationCode":"abcdef12-3456-7890-abcd-123456789012","partySize":2});return
  if req.url.startswith(host+"/api/admin?resource=nye_reservations"):
   route.fulfill(json={"reservations":[guest],"total":state["reservations"],"attendeeTotal":state["attendees"],"canCorrectContact":True});return
  if req.url.startswith(host):route.continue_();return
  route.abort()
 page.route("**/*",mock);page.add_init_script(f"localStorage.setItem('sb-synthetic-auth-token', {json.dumps(json.dumps(session))});")
 page.goto(host+"/event-admin/nye")
 expect(page.get_by_role("tab",name="Find a Guest")).to_be_visible(timeout=20000)
 expect(page.get_by_role("tab",name="Find a Guest")).to_have_attribute("aria-selected","true")
 expect(page.get_by_role("heading",name="RSVP administration")).not_to_be_visible()
 page.get_by_role("tab",name="Find a Guest").focus();page.keyboard.press("ArrowRight")
 expect(page.get_by_role("tab",name="RSVP Settings")).to_have_attribute("aria-selected","true")
 expect(page.get_by_role("heading",name="RSVP administration")).to_be_visible()
 expect(page.get_by_role("searchbox",name="Find a guest")).not_to_be_visible()
 page.get_by_role("tab",name="RSVP Settings").focus();page.keyboard.press("Home")
 expect(page.get_by_role("tab",name="Find a Guest")).to_have_attribute("aria-selected","true")
 page.get_by_role("tab",name="RSVP Settings").click()
 with page.expect_download() as event:page.get_by_role("button",name="Download printable guest list").click()
 html=Path(event.value.path()).read_text();assert "&lt;img" in html and "<img" not in html and "example.test" not in html
 with page.expect_download() as event:page.get_by_role("button",name="Download CSV").click()
 csv=Path(event.value.path()).read_text();assert "'=<img" in csv and "example.test" not in csv
 expect(page.get_by_label("Complimentary people capacity")).to_have_attribute("max","100")
 page.get_by_label("Complimentary people capacity").fill("90")
 page.get_by_role("tab",name="Find a Guest").click()
 page.get_by_role("searchbox",name="Find a guest").fill("Fixture")
 page.get_by_role("tab",name="RSVP Settings").click()
 expect(page.get_by_label("Complimentary people capacity")).to_have_value("90")
 page.get_by_role("tab",name="Find a Guest").click()
 expect(page.get_by_role("searchbox",name="Find a guest")).to_have_value("Fixture")
 page.get_by_role("tab",name="RSVP Settings").click()
 page.get_by_label("Enable public RSVP").uncheck()
 expect(page.get_by_role("button",name="Save RSVP settings")).to_be_disabled()
 page.get_by_label("I reviewed the capacity").check();page.get_by_role("button",name="Save RSVP settings").click()
 expect(page.get_by_text("RSVP settings saved.")).to_be_visible();expect(page.get_by_text("Closed",exact=True)).to_be_visible()
 page.get_by_label("Enable public RSVP").check();page.get_by_label("RSVP cutoff (Jamaica time)").fill("2026-12-31T20:00")
 page.get_by_label("I reviewed the capacity").check();page.get_by_role("button",name="Save RSVP settings").click()
 expect(page.get_by_text("Open",exact=True)).to_be_visible();assert state["cutoff"]=="2027-01-01T01:00:00.000Z"
 page.get_by_label("Guest's full name").fill("Manual Fixture")
 page.get_by_label("Guest's email").fill("manual@example.test")
 page.get_by_label("Total people including guest").fill("2")
 expect(page.get_by_role("button",name="Confirm manual RSVP")).to_be_disabled()
 page.get_by_label("I confirm these guest details").check();page.get_by_role("button",name="Confirm manual RSVP").click()
 expect(page.get_by_role("button",name="Retry same entry")).to_be_visible();page.get_by_role("button",name="Retry same entry").click()
 expect(page.get_by_text("Confirmed 2 people",exact=True)).to_be_visible();expect(page.get_by_text("No automatic email sent.",exact=True)).to_be_visible()
 assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
 print(f"PASS {width}px: owner controls, printable/CSV sanitization, close/reopen, Jamaica cutoff, explicit confirmation, same-key retry, guest count refresh")
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=["--no-sandbox","--disable-dev-shm-usage"],env={**os.environ,"TMPDIR":os.environ["TMPDIR"]})
 for width in [390,1024]:
  ctx=browser.new_context(viewport={"width":width,"height":844},accept_downloads=True);scenario(ctx,width);ctx.close()
 browser.close()
server.shutdown()

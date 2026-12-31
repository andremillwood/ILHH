"""Local paid priority form, unpaid confirmation, and gate check-in; all requests synthetic."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import threading,json,time,base64,os
os.environ["TMPDIR"]=str(Path.cwd()/".tmp")
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(Path.cwd()/"dist"),**kwargs)
 def do_GET(self):
  if self.path.startswith(("/new-years-eve","/event-admin/nye")):self.path="/index.html"
  return super().do_GET()
 def log_message(self,*args):pass
server=ThreadingHTTPServer(("127.0.0.1",0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
host=f"http://127.0.0.1:{server.server_port}"
payload=base64.urlsafe_b64encode(json.dumps({"exp":int(time.time()+3600),"sub":"fixture","role":"authenticated"}).encode()).decode().rstrip("=")
session={"access_token":f"eyJhbGciOiJIUzI1NiJ9.{payload}.synthetic","refresh_token":"synthetic","token_type":"bearer","expires_in":3600,"expires_at":int(time.time()+3600),"user":{"id":"fixture","email":"qa@example.test","aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{},"created_at":"2020-01-01T00:00:00Z"}}
code="33333333-3333-4333-8333-333333333333"
def scenario(browser,width):
 calls=[];state={"comp":"open","paid":"open","fail":True,"gateFail":True,"admitted":0,"priorityOpen":True}
 def mock(route):
  req=route.request
  if req.url.startswith(host+"/api/events?id=51"):
   route.fulfill(json={"id":51,"event_date":"2026-12-31","title":"Great Gatsby Masquerade","theme":"Great Gatsby Masquerade","venue_name":"Dulcé Lounge","venue_address":"22 Barbican Road","djs":[],"is_special":True});return
  if req.url==host+"/api/rsvps?action=nye":
   assert req.method=="GET";route.fulfill(json={"guestListState":state["comp"],"maxPartySize":6 if state["comp"]=="open" else 0,"checkoutUrl":None});return
  if req.url==host+"/api/rsvps?action=nye_paid":
   if req.method=="GET":route.fulfill(json={"state":state["paid"],"maxPartySize":6,"priorityUntil":"2027-01-01T04:59:00Z","priceJmd":2000});return
   b=req.post_data_json;calls.append(b);assert b["partySize"]==2 and "amount" not in b
   if state["fail"]:state["fail"]=False;route.fulfill(status=503,json={"error":"Uncertain result"});return
   assert calls[-1]==calls[-2]
   route.fulfill(json={"outcome":"reserved_unpaid","confirmationCode":code,"partySize":2,"amountDueJmd":4000,"priorityUntil":"2027-01-01T04:59:00Z"});return
  if req.url.startswith(host+"/api/admin?resource=nye_gate"):
   if req.method=="GET":
    route.fulfill(json={"summary":{"admitted":state["admitted"],"complimentary":0,"paid":state["admitted"],"total_jmd":state["admitted"]*2000,"cash_jmd":state["admitted"]*2000,"card_jmd":0,"transfer_jmd":0,"other_jmd":0,"opt_ins":0,"gate_open":True,"complimentary_open":True},"recent":[],"bookedPeople":100,"canExport":True,"paidPriority":{"reservedPeople":2,"reservations":1,"priorityOpen":state["priorityOpen"]}});return
   b=req.post_data_json
   if b.get("action")=="search_paid":route.fulfill(json={"reservations":[{"id":code,"name":"Paid Fixture","partySize":2,"admitted":state["admitted"]}]});return
   calls.append(b)
   assert b["paidReservationId"]==code and b["guestId"] is None and b["headcount"]==2 and b["expectedAmount"]==4000 and b["paymentMethod"]=="cash" and not b["optIn"]
   if state["gateFail"]:state["gateFail"]=False;route.fulfill(status=503,json={"error":"Connection lost"});return
   assert calls[-1]==calls[-2];state["admitted"]+=2;route.fulfill(json={"receipt":{"id":b["requestId"],"headcount":2,"kind":"paid","amountJmd":4000}});return
  if req.url.startswith(host+"/api/"):route.fulfill(json=[]);return
  if req.url.startswith(host):route.continue_();return
  route.abort()
 ctx=browser.new_context(viewport={"width":width,"height":844});page=ctx.new_page();page.route("**/*",mock);page.goto(host+"/new-years-eve#guest-list")
 expect(page.get_by_role("button",name="Reserve my spot")).to_be_visible(timeout=20000);assert not page.get_by_role("region",name="Paid priority entry").is_visible()
 state["comp"]="full";page.reload();expect(page.get_by_text("The complimentary RSVP list is full.")).to_be_visible(timeout=10000)
 paid=page.get_by_role("region",name="Paid priority entry")
 expect(paid.get_by_role("button",name="Reserve priority entry (pay at gate)")).to_be_visible()
 paid.get_by_label("Name",exact=True).fill("Paid Fixture");paid.get_by_label("Email",exact=True).fill("paid@example.test");paid.get_by_label("Additional guests").select_option("2")
 paid.get_by_role("button",name="Reserve priority entry (pay at gate)").click()
 expect(paid.get_by_role("button",name="Retry same reservation")).to_be_visible()
 paid.get_by_role("button",name="Retry same reservation").click()
 expect(paid.get_by_text("Priority RSVP reserved, unpaid")).to_be_visible()
 expect(paid.get_by_text("Save or screenshot this booking confirmation",exact=False)).to_be_visible()
 expect(paid.get_by_text(code,exact=True)).to_be_visible()
 assert "No confirmation email is sent." in paid.inner_text()
 assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
 state["paid"]="full";page.reload();expect(page.get_by_text("Paid priority allocation is full.",exact=False)).to_be_visible(timeout=10000)
 state["comp"]="open";page.reload();expect(page.get_by_role("button",name="Reserve my spot")).to_be_visible(timeout=10000);assert not page.get_by_role("region",name="Paid priority entry").is_visible()
 ctx.close()
 ctx=browser.new_context(viewport={"width":width,"height":844});page=ctx.new_page();page.route("**/*",mock)
 page.add_init_script(f"localStorage.setItem('sb-synthetic-auth-token', {json.dumps(json.dumps(session))});")
 page.goto(host+"/event-admin/nye/gate")
 expect(page.get_by_role("button",name="Paid RSVP",exact=True)).to_be_visible(timeout=15000)
 page.get_by_role("button",name="Paid RSVP",exact=True).click()
 page.get_by_label("Find paid priority RSVP").fill("Paid Fixture");page.get_by_role("button",name="Search paid RSVP").click()
 page.get_by_role("button",name="Paid Fixture").click()
 expect(page.get_by_role("button",name="Record payment & admit 2")).to_be_disabled()
 page.get_by_text("Confirm J$4,000 received in full",exact=True).click();page.get_by_role("button",name="Record payment & admit 2").click()
 expect(page.get_by_role("button",name="Retry same entry")).to_be_visible();page.get_by_role("button",name="Retry same entry").click()
 expect(page.get_by_text("2 people admitted",exact=True)).to_be_visible()
 page.get_by_label("Find paid priority RSVP").fill("Paid Fixture");page.get_by_role("button",name="Search paid RSVP").click()
 expect(page.get_by_text("2/2 admitted")).to_be_visible()
 state["priorityOpen"]=False;page.get_by_role("button",name="Refresh",exact=True).click()
 expect(page.get_by_text("Priority expires at 11:59 p.m.",exact=False)).to_be_visible()
 assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
 ctx.close();print(f"PASS {width}px: paid form only after comp close/full, exact retry and unpaid code, full/reopen, paid gate even during complimentary window, explicit payment, duplicate count and priority expiry")
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=["--no-sandbox","--disable-dev-shm-usage"],env={**os.environ,"TMPDIR":os.environ["TMPDIR"]})
 for width in [390,1024]:scenario(browser,width)
 browser.close()
server.shutdown()

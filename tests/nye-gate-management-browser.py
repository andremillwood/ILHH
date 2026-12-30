"""Synthetic local browser checks, no live guest/payment/email requests."""
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import threading,json,time,base64,os
os.environ["TMPDIR"]=str(Path.cwd()/".tmp")
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(Path.cwd()/"dist"),**kwargs)
 def do_GET(self):
  if self.path.startswith("/event-admin"): self.path="/index.html"
  return super().do_GET()
 def log_message(self,*args): pass
server=ThreadingHTTPServer(("127.0.0.1",0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
host=f"http://127.0.0.1:{server.server_port}"; body=base64.urlsafe_b64encode(json.dumps({"exp":int(time.time()+3600),"sub":"fixture","role":"authenticated"}).encode()).decode().rstrip("=")
session={"access_token":f"eyJhbGciOiJIUzI1NiJ9.{body}.synthetic","refresh_token":"synthetic","token_type":"bearer","expires_in":3600,"expires_at":int(time.time()+3600),"user":{"id":"fixture","email":"qa@example.test","aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{},"created_at":"2020-01-01T00:00:00Z"}}
guest={"id":"33333333-3333-4333-8333-333333333333","name":"Fixture Party","partySize":6,"admitted":0}
def scenario(page,width):
 records=[];submitted=[];state={"failOnce":True,"gateOpen":True,"free":True,"denied":False}
 def route_handler(route):
  req=route.request
  if req.url.startswith(host+"/api/admin?resource=nye_gate"):
   assert req.headers.get("authorization","").startswith("Bearer ")
   if state["denied"]: route.fulfill(status=403,json={"error":"Denied"});return
   if req.method=="GET":
    paid=sum(x["headcount"] for x in records if x["expectedAmount"]);free=sum(x["headcount"] for x in records if not x["expectedAmount"])
    route.fulfill(json={"summary":{"admitted":paid+free,"complimentary":free,"paid":paid,"total_jmd":sum(x["expectedAmount"] for x in records),"cash_jmd":0,"card_jmd":4000 if paid else 0,"transfer_jmd":0,"other_jmd":0,"opt_ins":1 if paid else 0,"gate_open":state["gateOpen"],"complimentary_open":state["free"]},"recent":[],"bookedPeople":6,"canExport":True});return
   b=req.post_data_json
   if b.get("action")=="search":
    route.fulfill(json={"reservations":[{**guest,"admitted":sum(x["headcount"] for x in records if x["guestId"]==guest["id"])}]});return
   submitted.append(b)
   if b["guestId"] is None and state["failOnce"]:
    state["failOnce"]=False;route.fulfill(status=503,json={"error":"Connection lost"});return
   records.append(b);route.fulfill(json={"receipt":{"id":b["requestId"],"headcount":b["headcount"],"kind":"paid" if b["expectedAmount"] else "complimentary","amountJmd":b["expectedAmount"]}});return
  if req.url.startswith(host): route.continue_();return
  route.abort()
 page.route("**/*",route_handler)
 page.add_init_script(f"localStorage.setItem('sb-synthetic-auth-token', {json.dumps(json.dumps(session))});")
 page.goto(host+"/event-admin/nye/gate")
 expect(page.get_by_text("Open · RSVP complimentary")).to_be_visible(timeout=20000)
 page.get_by_label("Find RSVP").fill("Fixture");page.get_by_role("button",name="Search RSVP").click()
 page.get_by_role("button",name="Fixture Party").click()
 expect(page.locator("#headcount")).to_have_value("6")
 page.get_by_label("Remove person").click();page.get_by_role("button",name="Admit 5").click()
 expect(page.get_by_text("5 people admitted",exact=True)).to_be_visible()
 page.get_by_label("Find RSVP").fill("Fixture");page.get_by_role("button",name="Search RSVP").click()
 expect(page.get_by_text("5/6 admitted")).to_be_visible()
 page.get_by_role("button",name="Paid walk-in").click()
 page.get_by_label("Add person").click()
 page.get_by_label("Payment received via").select_option("card")
 expect(page.get_by_role("button",name="Record payment & admit 2")).to_be_disabled()
 page.get_by_text("Confirm J$4,000 received in full",exact=True).click()
 page.get_by_text("Yes, I agree to receive",exact=False).click()
 page.get_by_label("Guest’s email").fill("opt@example.test")
 page.get_by_role("button",name="Record payment & admit 2").click()
 expect(page.get_by_role("button",name="Retry same entry")).to_be_visible()
 page.get_by_role("button",name="Retry same entry").click()
 expect(page.get_by_text("2 people admitted",exact=True)).to_be_visible()
 assert submitted[1]==submitted[2]
 assert records[0]["optIn"] is False and "email" not in records[0]
 assert records[1]["expectedAmount"]==4000 and records[1]["optIn"] and records[1]["email"]=="opt@example.test"
 assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
 page.screenshot(path=f".tmp/gate-{width}.png",full_page=True)
 state["gateOpen"]=False;state["free"]=False;page.get_by_role("button",name="Refresh",exact=True).click()
 expect(page.get_by_text("Gate closed · Opens 9 p.m. Dec 31")).to_be_visible()
 expect(page.get_by_role("button",name="Record payment & admit 1")).to_be_disabled()
 print(f"PASS {width}px RSVP partial admission, paid confirmation, consent, exact retry, closed gate")
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=["--no-sandbox","--disable-dev-shm-usage"],env={**os.environ,"TMPDIR":os.environ["TMPDIR"]})
 for width in [390,1024]:
  ctx=browser.new_context(viewport={"width":width,"height":844});page=ctx.new_page();scenario(page,width);ctx.close()
 ctx=browser.new_context(viewport={"width":390,"height":844});page=ctx.new_page();page.route("**/*",lambda r:r.continue_() if r.request.url.startswith(host) else r.abort());page.goto(host+"/event-admin/nye/gate");expect(page.get_by_role("button",name="Continue with Google")).to_be_visible(timeout=20000);ctx.close();print("PASS signed-out private gate")
 browser.close()
server.shutdown()

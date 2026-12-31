"""Synthetic scoped staff export, never access actual guest records."""
from playwright.sync_api import sync_playwright,expect
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import threading,json,time,base64,os
os.environ["TMPDIR"]=str(Path.cwd()/".tmp")
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(Path.cwd()/"dist"),**kwargs)
 def do_GET(self):
  if self.path.startswith("/event-admin/"): self.path="/index.html"
  return super().do_GET()
 def log_message(self,*args):pass
server=ThreadingHTTPServer(("127.0.0.1",0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
host=f"http://127.0.0.1:{server.server_port}"
payload=base64.urlsafe_b64encode(json.dumps({"exp":int(time.time()+3600),"sub":"fixture","role":"authenticated"}).encode()).decode().rstrip("=")
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=["--no-sandbox","--disable-dev-shm-usage"],env={**os.environ,"TMPDIR":os.environ["TMPDIR"]})
 for width,email in [(390,"events.adminandmanagement@gmail.com"),(1024,"tanyathelwell@gmail.com")]:
  session={"access_token":f"eyJhbGciOiJIUzI1NiJ9.{payload}.synthetic","refresh_token":"synthetic","token_type":"bearer","expires_in":3600,"expires_at":int(time.time()+3600),"user":{"id":"fixture","email":email,"aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{},"created_at":"2020-01-01T00:00:00Z"}}
  context=browser.new_context(viewport={"width":width,"height":844},accept_downloads=True);page=context.new_page();calls=[];expired=False
  def mocked(route):
   req=route.request
   if req.url.startswith(host+"/api/admin?resource=nye_reservations"):
    if expired:route.fulfill(status=403,json={"error":"Expired"});return
    route.fulfill(json={"reservations":[],"total":0,"canCorrectContact":False,"canExportRsvp":True});return
   if req.url.startswith(host+"/api/admin?resource=nye_rsvp_controls"):
    assert req.method=="POST" and req.post_data_json in [{"action":"export"},{"action":"export_paid"}];calls.append(req.post_data_json)
    if expired:route.fulfill(status=403,json={"error":"Verified event owner or approved NYE export staff access required"});return
    route.fulfill(json={"asOf":"2026-12-31T17:00:00Z","reservations":1,"attendees":2,"rows":[{"name":"=<Fixture Guest>","partySize":2}]});return
   if req.url.startswith(host):route.continue_();return
   route.abort()
  page.route("**/*",mocked);page.add_init_script(f"localStorage.setItem('sb-synthetic-auth-token', {json.dumps(json.dumps(session))});")
  page.goto(host+"/event-admin/nye")
  expect(page.get_by_role("region",name="NYE staff guest list export")).to_be_visible(timeout=20000)
  assert not page.get_by_role("region",name="NYE RSVP owner controls").is_visible()
  assert not page.get_by_role("button",name="Save RSVP settings").is_visible()
  assert not page.get_by_role("button",name="Confirm manual RSVP").is_visible()
  with page.expect_download() as download:page.get_by_role("button",name="Download printable guest list").click()
  html=Path(download.value.path()).read_text();assert "&lt;Fixture Guest&gt;" in html and "&amp;#9744;" not in html and "&#9744;" in html and email not in html and "Confirmation code" not in html
  with page.expect_download() as download:page.get_by_role("button",name="Download CSV").click()
  csv=Path(download.value.path()).read_text();assert "'=<Fixture Guest>" in csv and email not in csv
  with page.expect_download() as download:page.get_by_role("button",name="Download printable paid priority list").click()
  paid_html=Path(download.value.path()).read_text();assert "paid priority reservations (pay at gate)" in paid_html and "not proof of payment" in paid_html and email not in paid_html
  assert len(calls)==3
  expired=True;page.get_by_role("button",name="Download printable guest list").click()
  expect(page.get_by_role("alert").filter(has_text="Verified event owner or approved NYE export staff access required")).to_be_visible()
  page.get_by_role("button",name="Refresh",exact=True).click()
  expect(page.get_by_role("region",name="NYE staff guest list export")).not_to_be_visible()
  assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
  context.close();print(f"PASS {width}px: exact scoped staff print/CSV, no owner controls, export denied on expiry, UI removed on refresh")
 browser.close()
server.shutdown()

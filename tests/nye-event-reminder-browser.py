"""Local owner UI fixture, all API/provider requests intercepted. No real recipients."""
from playwright.sync_api import sync_playwright,expect
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import os,time,base64,json,threading
from urllib.parse import urlparse,parse_qs
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(Path.cwd()/"dist"),**kw)
 def do_GET(self):
  if self.path.startswith("/admin"):self.path="/index.html"
  return super().do_GET()
 def log_message(self,*a):pass
server=ThreadingHTTPServer(("127.0.0.1",0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
host=f"http://127.0.0.1:{server.server_port}"
def session(email):
 body=base64.urlsafe_b64encode(json.dumps({"exp":int(time.time()+3600),"sub":"fixture","role":"authenticated"}).encode()).decode().rstrip("=")
 return {"access_token":f"eyJhbGciOiJIUzI1NiJ9.{body}.synthetic","refresh_token":"synthetic","token_type":"bearer","expires_in":3600,"expires_at":int(time.time()+3600),"user":{"id":"fixture","email":email,"aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{},"created_at":"2020-01-01T00:00:00Z"}}
cutoff="2026-12-31T19:00:00.000Z";campaign="ilhh-nye-2026-event-reminder-v1";message="f"*64
with sync_playwright() as playwright:
 browser=playwright.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=["--no-sandbox","--disable-dev-shm-usage"])
 for width in (390,1024):
  ctx=browser.new_context(viewport={"width":width,"height":844},service_workers="block")
  page=ctx.new_page();calls=[];state={"digest":"a"*64,"eligible":7,"unknown":False};errors=[]
  page.on("pageerror",lambda e:errors.append(str(e)))
  page.add_init_script(f"localStorage.setItem('sb-example-auth-token',{json.dumps(json.dumps(session('andremillwood@gmail.com')))});")
  def mock(route):
   req=route.request;u=urlparse(req.url);q=parse_qs(u.query)
   if req.url.startswith(host+"/api/admin?resource=nye_event_reminder"):
    assert req.headers.get("authorization","").startswith("Bearer ")
    if req.method=="GET":
     phase=q.get("phase",["initial"])[0]
     if phase=="catchup":assert q.get("cutoff")==[cutoff]
     if "cutoff" in q:assert q["cutoff"]==[cutoff]
     calls.append(("GET",phase))
     count=2 if phase=="catchup" else state["eligible"];digest="c"*64 if phase=="catchup" else state["digest"]
     route.fulfill(json={"campaign":campaign,"phase":phase,"cutoff":cutoff,"eligible":count,"activePrimary":9,"complimentaryPrimary":6,"paidPriorityPrimary":3,"invalid":0,"duplicates":0,"phaseExcluded":9-count,"digest":digest,"messageDigest":message,"batchSize":5,"subject":"Tonight: I Luv Hip Hop NYE | Let's bring in 2027 together","body":"Exact synthetic preview","from":"ILHH Event Fixture","replyTo":"andremillwood@gmail.com","sendOpen":True});return
    assert req.method=="POST"
    b=req.post_data_json;phase=b["phase"];offset=b["offset"];count=2 if phase=="catchup" else state["eligible"];digest="c"*64 if phase=="catchup" else state["digest"]
    assert b=={"campaign":campaign,"phase":phase,"cutoff":cutoff,"count":count,"digest":digest,"messageDigest":message,"offset":offset,"confirm":True}
    calls.append(("POST",phase,offset))
    unknown=state["unknown"] and phase=="initial"
    accepted=1 if unknown else min(5,count-offset)
    nextOffset=offset+accepted
    route.fulfill(json={"campaign":campaign,"phase":phase,"cutoff":cutoff,"eligible":count,"digest":digest,"messageDigest":message,"offset":offset,"accepted":accepted,"unknown":1 if unknown else 0,"rejected":0,"nextOffset":nextOffset,"complete":nextOffset==count and not unknown,"stopped":"provider_unconfirmed" if unknown else None});return
   if req.url==host+"/api/admin":
    route.fulfill(json={"totalEvents":10,"totalMembers":20,"totalRsvps":45,"legacyRsvps":18,"guestListRsvps":27,"nyeConfirmedRsvps":27});return
   if req.url.startswith(host+"/api/admin"):route.fulfill(json=[] if "resource=rsvps" in req.url else {});return
   if req.url.startswith(host) and req.method=="GET":route.continue_();return
   route.abort()
  page.route("**/*",mock)
  page.goto(host+"/admin?tab=rsvps")
  panel=page.get_by_role("region",name="NYE event reminder")
  expect(panel).to_be_visible(timeout=20000)
  assert calls==[]
  panel.get_by_role("button",name="NYE event reminder").click()
  assert calls==[]
  panel.get_by_role("button",name="Review initial reminder").click()
  expect(panel.get_by_text("7 unique eligible recipients",exact=False)).to_be_visible()
  assert calls==[("GET","initial")]
  send=panel.get_by_role("button",name="Send approved reminder")
  expect(send).to_be_disabled()
  panel.get_by_label("Send this exact approved reminder",exact=False).check();send.click()
  expect(panel.get_by_text("Provider-confirmed coverage: 7 of 7.",exact=False)).to_be_visible()
  assert [c for c in calls if c[0]=="POST"]==[("POST","initial",0),("POST","initial",5)]
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  raw=page.evaluate("localStorage.getItem('ilhh-nye-event-reminder-v1-aggregate')")
  saved=json.loads(raw);assert saved["cutoff"]==cutoff and saved["runs"]["initial"]["offset"]==7;assert '@' not in raw
  page.reload();panel=page.get_by_role("region",name="NYE event reminder");panel.get_by_role("button",name="NYE event reminder").click()
  panel.get_by_role("button",name="Review initial reminder").click()
  expect(panel.get_by_role("button",name="Coverage confirmed")).to_be_disabled()
  assert len([c for c in calls if c[0]=="POST"])==2
  panel.get_by_role("button",name="Review 5 p.m. catch-up").click()
  expect(panel.get_by_text("2 unique eligible recipients",exact=False)).to_be_visible()
  panel.get_by_label("Send this exact approved reminder",exact=False).check();panel.get_by_role("button",name="Send approved reminder").click()
  expect(panel.get_by_text("Provider-confirmed coverage: 2 of 2.",exact=False)).to_be_visible()
  assert [c for c in calls if c[0]=="POST"][-1]==("POST","catchup",0)
  # Snapshot changed, restart from offset zero, then preserve ambiguous stop.
  state.update(digest="b"*64,eligible=8,unknown=True)
  panel.get_by_role("button",name="Review initial reminder").click()
  expect(panel.get_by_text("Provider-confirmed coverage: 0 of 8.",exact=False)).to_be_visible()
  panel.get_by_label("Send this exact approved reminder",exact=False).check();panel.get_by_role("button",name="Send approved reminder").click()
  expect(panel.get_by_role("alert")).to_contain_text("provider_unconfirmed")
  assert [c for c in calls if c[0]=="POST"][-1]==("POST","initial",0)
  expect(panel.get_by_role("button",name="Send approved reminder")).to_be_disabled()
  saved=json.loads(page.evaluate("localStorage.getItem('ilhh-nye-event-reminder-v1-aggregate')"))
  assert saved["runs"]["initial"]["offset"]==1 and saved["runs"]["initial"]["stopped"]=="provider_unconfirmed"
  page.reload();panel=page.get_by_role("region",name="NYE event reminder");panel.get_by_role("button",name="NYE event reminder").click();panel.get_by_role("button",name="Review initial reminder").click()
  expect(panel.get_by_text("Provider-confirmed coverage: 1 of 8.",exact=False)).to_be_visible()
  expect(panel.get_by_role("button",name="Send approved reminder")).to_be_disabled()
  assert errors==[],errors
  ctx.close();print(f"PASS {width}: no render/GET send, exact batch offsets, persisted old/new phases, digest reset, unknown stop/reload, no roster.",flush=True)
 ctx=browser.new_context(service_workers="block")
 page=ctx.new_page();page.route("**/*",mock)
 page.add_init_script(f"localStorage.setItem('sb-example-auth-token',{json.dumps(json.dumps(session('staff@example.invalid')))});")
 page.goto(host+"/admin?tab=rsvps")
 page.wait_for_timeout(800);assert page.get_by_role("region",name="NYE event reminder").count()==0
 print("PASS non-owner reminder panel absent",flush=True);ctx.close();browser.close()
server.shutdown()

"""Local, synthetic browser test. Never contacts actual RSVP records or sends mail."""
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import threading, json, time, base64, os
os.environ["TMPDIR"]=str(Path.cwd()/".tmp")
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(Path.cwd()/"dist"),**kwargs)
    def do_GET(self):
        if self.path.startswith(("/admin","/new-years-eve")): self.path="/index.html"
        return super().do_GET()
    def log_message(self,*args): pass
server=ThreadingHTTPServer(("127.0.0.1",0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
host=f"http://127.0.0.1:{server.server_port}"
def jwt_token():
    body=base64.urlsafe_b64encode(json.dumps({"exp":int(time.time()+3600),"sub":"fixture","role":"authenticated"}).encode()).decode().rstrip("=")
    return f"eyJhbGciOiJIUzI1NiJ9.{body}.synthetic"
user={"id":"fixture","email":"qa@example.test","aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{},"created_at":"2020-01-01T00:00:00Z"}
session={"access_token":jwt_token(),"refresh_token":"synthetic","token_type":"bearer","expires_in":3600,"expires_at":int(time.time()+3600),"user":user}
fixtures=[{"id":f"00000000-0000-4000-8000-{i:012d}","name":f"Guest {i}","created_at":"2026-12-29T19:00:00Z"} for i in range(100)]
target={"id":"abcdef12-3456-7890-abcd-123456789012","name":"Jane Gate Fixture","created_at":"2026-12-29T19:01:00Z"}
target.update({"party_size":6,"revision":1,"edited_at":None})
calls=[]
def mock(route):
    req=route.request
    if req.url.startswith(host+"/api/events?id=51"):
        route.fulfill(json={"id":51,"event_date":"2026-12-31","title":"Great Gatsby Masquerade","theme":"Great Gatsby Masquerade","venue_name":"Dulcé Lounge","venue_address":"22 Barbican Road","djs":[],"is_special":True});return
    if req.url.startswith(host+"/api/rsvps?action=nye"):
        if req.method=="POST":
            b=req.post_data_json; assert b["email"]=="guest@example.test" and b["partySize"]==6
            calls.append("party-submit");route.fulfill(json={"confirmationCode":target["id"],"partySize":6,"guestEmail":"accepted"});return
        route.fulfill(json={"guestListState":"open","maxPartySize":6,"checkoutUrl":None});return
    if req.url.startswith(host+"/api/admin?resource=nye_reservations"):
        assert req.headers.get("authorization","").startswith("Bearer ")
        route.fulfill(json={"reservations":[target],"total":1,"attendeeTotal":6,"canCorrectContact":True});return
    if req.url==host+"/api/admin":
        route.fulfill(json={"totalEvents":10,"totalMembers":20,"totalRsvps":45,"legacyRsvps":18,"guestListRsvps":27,"nyeConfirmedRsvps":1,"nyeConfirmedPeople":6});return
    if req.url.startswith(host+"/api/"):
        route.fulfill(json=[]);return
    if req.url.startswith(host):route.continue_();return
    route.abort()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=["--no-sandbox","--disable-dev-shm-usage"],env={**os.environ,"TMPDIR":os.environ["TMPDIR"]})
    for width in [390,1440]:
        context=browser.new_context(viewport={"width":width,"height":844});page=context.new_page();page.route("**/*",mock)
        page.goto(host+"/new-years-eve#guest-list")
        expect(page.get_by_label("Additional guests")).to_be_visible(timeout=20000)
        expect(page.get_by_label("Additional guests").locator("option")).to_have_count(6)
        page.get_by_label("Name",exact=True).fill("Synthetic Guest")
        page.get_by_label("Email",exact=True).fill("guest@example.test")
        page.get_by_label("Additional guests").select_option("6")
        page.get_by_role("button",name="Reserve 6 spots").click()
        expect(page.get_by_text("Your party of 6 is confirmed.",exact=False)).to_be_visible()
        expect(page.get_by_text(target["id"],exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        context.close()
        context=browser.new_context(viewport={"width":width,"height":844});page=context.new_page();page.route("**/*",mock)
        page.add_init_script(f"localStorage.setItem('sb-synthetic-auth-token', {json.dumps(json.dumps(session))});")
        page.goto(host+"/admin?tab=rsvps")
        expect(page.get_by_text("RSVP confirmed · 6 people",exact=True)).to_be_visible(timeout=20000)
        expect(page.get_by_text("6 people",exact=True)).to_be_visible()
        page.get_by_role("button",name="Remove RSVP").click()
        expect(page.get_by_text("frees 6 places",exact=False)).to_be_visible()
        context.close()
        print(f"PASS {width}px group form, group code, staff party headcount and cancellation copy")
    assert calls==["party-submit","party-submit"]
    browser.close()
server.shutdown()

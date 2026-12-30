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
calls=[]
def mock(route):
    req=route.request
    if req.url.startswith(host+"/api/events?id=51"):
        route.fulfill(json={"id":51,"event_date":"2026-12-31","title":"Great Gatsby Masquerade","theme":"Great Gatsby Masquerade","venue_name":"Dulcé Lounge","venue_address":"22 Barbican Road","djs":[],"is_special":True});return
    if req.url.startswith(host+"/api/rsvps?action=nye"):
        if req.method=="POST":
            assert req.post_data_json["email"]=="guest@example.test"
            route.fulfill(json={"confirmationCode":target["id"],"guestEmail":"accepted"});return
        route.fulfill(json={"guestListState":"open","checkoutUrl":None});return
    if req.url.startswith(host+"/api/admin?resource=nye_rsvp_confirmations"):
        if req.method=="POST":
            assert req.post_data_json["confirm"] is True
            calls.append("confirmed-retry")
            route.fulfill(json={"recovered":1,"remaining":0});return
        route.fulfill(json={"total":1,"accepted":1 if "confirmed-retry" in calls else 0,"pending":0 if "confirmed-retry" in calls else 1,"review":0});return
    if req.url.startswith(host+"/api/admin?resource=nye_guest_email"):
        if req.method=="POST":
            payload=req.post_data_json
            assert payload["count"]==2 and payload["confirm"] is True and payload["digest"]=="fixture-digest"
            assert len(payload["flyer"])==3300488
            route.fulfill(json={"accepted":2,"eligible":2,"remaining":0,"stopped":None});return
        route.fulfill(json={"campaign":"ilhh-nye-2026-guest-update-v1","total":2,"eligible":2,"excluded":0,"digest":"fixture-digest","subject":"Approved NYE guest update","body":"Free before 10 p.m. with RSVP","from":"ILHH Events","replyTo":"andremillwood@gmail.com"});return
    if req.url==host+"/api/admin":
        route.fulfill(json={"totalEvents":10,"totalMembers":20,"totalRsvps":45,"legacyRsvps":18,"guestListRsvps":27,"nyeConfirmedRsvps":27});return
    if req.url.startswith(host+"/api/admin"):
        if "resource=nye_reservations" in req.url:
            assert req.headers.get("authorization","").startswith("Bearer ")
            if req.method=="POST":
                q=req.post_data_json["query"]; calls.append(q)
                assert q not in req.url
                if q=="offline":
                    route.fulfill(status=503,content_type="application/json",body='{}');return
                found=[target] if q in ("jane gate","guest@example.test",target["id"]) else []
                route.fulfill(json={"reservations":found,"total":len(found)});return
            route.fulfill(json={"reservations":fixtures,"total":101});return
        route.fulfill(json=[] if "resource=rsvps" in req.url else {});return
    if req.url.startswith(host):
        route.continue_();return
    route.abort()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None,args=["--no-sandbox","--disable-dev-shm-usage"], env={**os.environ,"TMPDIR":os.environ["TMPDIR"]})
    for width in [390,1440]:
        context=browser.new_context(viewport={"width":width,"height":844})
        page=context.new_page()
        page.route("**/*",mock)
        page.add_init_script(f"localStorage.setItem('sb-synthetic-auth-token', {json.dumps(json.dumps(session))});")
        page.goto(host+"/admin?tab=rsvps")
        expect(page.get_by_role("heading",name="NYE Gate RSVP Lookup")).to_be_visible(timeout=15000)
        expect(page.get_by_text("Free before 10 p.m. with confirmed RSVP",exact=False)).to_be_visible()
        expect(page.get_by_text("Showing 100 of 101",exact=False)).to_be_visible()
        page.get_by_role("button",name="Overview",exact=True).click()
        expect(page.get_by_text("Total RSVP records",exact=True)).to_be_visible()
        expect(page.get_by_text("45",exact=True)).to_be_visible()
        expect(page.get_by_text("18 legacy · 27 guest-list records",exact=True)).to_be_visible()
        expect(page.get_by_text("NYE Confirmed People",exact=True)).to_be_visible()
        page.get_by_role("button",name="Open NYE guest list",exact=True).click()
        expect(page.get_by_text("Showing 100 of 101",exact=False)).to_be_visible()
        search=page.get_by_role("searchbox",name="Find a guest")
        for q in ["jane gate","guest@example.test",target["id"]]:
            search.fill(q); page.get_by_role("button",name="Search",exact=True).click()
            expect(page.get_by_text(target["name"],exact=False)).to_be_visible()
            expect(page.get_by_text("1 matching reservation",exact=True)).to_be_visible()
        search.fill("no guest match"); search.press("Enter")
        expect(page.get_by_text("No matching confirmed RSVP",exact=False)).to_be_visible()
        search.fill("offline"); search.press("Enter")
        expect(page.get_by_role("alert")).to_contain_text("Could not verify")
        page.get_by_role("button",name="Clear",exact=True).click()
        expect(page.get_by_text("101 confirmed reservations",exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        context.close()
        print(f"PASS {width}px: full-list search, email, code, no match, errors, clear, width")
    context=browser.new_context()
    page=context.new_page();page.route("**/*",mock)
    page.goto(host+"/admin?tab=rsvps");page.wait_for_url(host+"/")
    assert not page.get_by_role("heading",name="NYE Gate RSVP Lookup").is_visible()
    print("PASS unauthenticated gate redirection")
    page.goto(host+"/new-years-eve#guest-list")
    expect(page.get_by_text("Reserve for yourself and up to five additional guests",exact=False)).to_contain_text("Free before 10 p.m. with confirmed RSVP")
    page.get_by_label("Name",exact=True).fill("Synthetic Guest")
    page.get_by_label("Email",exact=True).fill("guest@example.test")
    page.get_by_role("button",name="Reserve my spot").click()
    expect(page.get_by_text("Your spot is reserved for one person.",exact=False)).to_contain_text("Free before 10 p.m.")
    expect(page.get_by_text(target["id"],exact=True)).to_be_visible()
    expect(page.get_by_text("Your confirmation email was sent.",exact=False)).to_be_visible()
    print("PASS public RSVP form and confirmation copy (synthetic only)")
    context=browser.new_context(viewport={"width":390,"height":844})
    page=context.new_page();page.route("**/*",mock)
    owner_session={**session,"user":{**user,"email":"andremillwood@gmail.com"}}
    page.add_init_script(f"localStorage.setItem('sb-synthetic-auth-token', {json.dumps(json.dumps(owner_session))});")
    page.goto(host+"/admin?tab=rsvps")
    page.get_by_role("button",name="Check email status").click()
    expect(page.get_by_text("0 of 1 provider accepted",exact=False)).to_be_visible()
    page.get_by_role("button",name="Retry up to 5 pending emails").click()
    expect(page.get_by_text("1 of 1 provider accepted",exact=False)).to_be_visible()
    print("PASS owner-only confirmation recovery (synthetic only)")
    page.get_by_role("button",name="Email confirmed NYE guests").click()
    expect(page.get_by_text("2 eligible confirmed guests",exact=False)).to_be_visible()
    expect(page.get_by_role("button",name="Send approved email")).to_be_disabled()
    page.get_by_label("Exact approved Gatsby flyer").set_input_files(os.environ["NYE_FLYER_PATH"])
    page.get_by_role("checkbox").check()
    page.get_by_role("button",name="Send approved email").click()
    expect(page.get_by_text("Provider accepted or previously accepted 2 of 2",exact=False)).to_be_visible()
    expect(page.get_by_role("button",name="Send approved email")).to_be_disabled()
    print("PASS owner-only campaign review, original attachment and synthetic provider acceptance")
    browser.close()
server.shutdown()

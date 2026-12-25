#!/usr/bin/env python3
"""Read-only production checks. Uses only the public client key shipped in the website."""
from datetime import datetime, timezone
from pathlib import Path
import json
import re
import sys
import urllib.error
import urllib.request

root = Path(__file__).resolve().parents[1]
config = (root / "config.js").read_text()
def config_value(name):
    match = re.search(r"export\s+const\s+" + name + r"\s*=\s*['\"]([^'\"]+)['\"]", config)
    if not match:
        raise RuntimeError("Public configuration is missing " + name)
    return match.group(1)
base = config_value("supabaseURL")
key = config_value("supabasePublishableKey")
def request(url, method="GET", body=None, headers=None):
    req = urllib.request.Request(url, method=method, data=body, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()

checks = []
status, _ = request(base + "/functions/v1/jarvis-mcp", "POST", b"{}",
                    {"Content-Type": "application/json"})
checks.append(("Unauthenticated MCP requests rejected", status == 401))
status, data = request(base + "/.well-known/oauth-authorization-server/auth/v1")
checks.append(("OAuth discovery available", status == 200 and "authorization_endpoint" in json.loads(data)))
status, data = request(base + "/rest/v1/rpc/mcp_public_status", "POST", b"{}",
                      {"apikey": key, "Content-Type": "application/json"})
runtime = json.loads(data) if status == 200 else {}
checks.append(("MCP enabled", runtime.get("enabled") is True))
checks.append(("Hourly cleanup healthy", runtime.get("maintenanceHealthy") is True))
checks.append(("Current permission schema", runtime.get("permissionsVersion") == 2))
status, data = request("https://omarhatim79.github.io/jarvis-connect/oauth/consent/")
checks.append(("Consent page available", status == 200 and b'module-permissions' in data))
status, data = request("https://omarhatim79.github.io/jarvis-connect/vendor/supabase.js")
checks.append(("Bundled auth library available", status == 200 and len(data) > 1000))
status, data = request("https://omarhatim79.github.io/jarvis-connect/privacy.html")
checks.append(("Public privacy policy available", status == 200 and b'Retention' in data))
expiry = datetime(2027, 6, 20, 22, 19, 22, tzinfo=timezone.utc)
days = (expiry - datetime.now(timezone.utc)).days
checks.append(("Apple OAuth secret has at least 30 days remaining", days >= 30))
if days < 60:
    print("::warning::Rotate the Apple OAuth secret soon and update its expiry in this monitor.")
for name, ok in checks:
    print(("PASS " if ok else "FAIL ") + name)
sys.exit(0 if all(ok for _, ok in checks) else 1)

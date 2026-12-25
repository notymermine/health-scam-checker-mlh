"""Vercel Python function: token-gated wrapper around the SAME Agent 03
regulatory runner the local server uses (server/regulatory_runner.py ->
modules/regulatory_identity). It is not a public proxy:

- Requires header x-internal-token == env VERIHEALTH_INTERNAL_TOKEN; 401
  otherwise, and 503 if the token is not configured at all.
- Lookup mode is derived from THIS deployment's env (LIVE_LOOKUPS /
  REGULATORY_FIXTURES), never from the request body, so callers cannot force
  live third-party lookups through this deployment.
- Errors return only the exception type, never request content.
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'server'))

from regulatory_runner import disabled_fetch, fixture_fetch  # noqa: E402
from regulatory_identity import Verifier  # noqa: E402


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        token = os.environ.get('VERIHEALTH_INTERNAL_TOKEN')
        if not token:
            return self._reply(503, {'error': 'regulatory function not configured'})
        if self.headers.get('x-internal-token') != token:
            return self._reply(401, {'error': 'unauthorized'})
        if os.environ.get('LIVE_LOOKUPS') == '1':
            mode = 'live'
        elif os.environ.get('REGULATORY_FIXTURES') == '1':
            mode = 'fixture'
        else:
            mode = 'disabled'
        try:
            length = int(self.headers.get('content-length') or 0)
            request = json.loads(self.rfile.read(length) or b'{}')
            fetch = {'live': None, 'fixture': fixture_fetch, 'disabled': disabled_fetch}[mode]
            verifier = Verifier(**({} if fetch is None else {'fetch': fetch}))
            action = request.get('action')
            if action == 'check_product':
                result = verifier.check_product(request['query'])
            elif action == 'promoter':
                result = verifier.promoter(**request['fields'])
            else:
                raise ValueError('unknown action')
            return self._reply(200, result)
        except Exception as error:
            return self._reply(400, {'error': type(error).__name__})

    def _reply(self, status, body):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', 'application/json')
        self.send_header('cache-control', 'no-store')
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *args):  # no request logging: paths can carry product names
        pass

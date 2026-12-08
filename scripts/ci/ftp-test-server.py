#!/usr/bin/env python3
"""Local FTP server for tests only. Usage: ftp-test-server.py <root> <port> [tls-cert.pem]"""
import sys
from pyftpdlib.authorizers import DummyAuthorizer
from pyftpdlib.handlers import FTPHandler, TLS_FTPHandler
from pyftpdlib.servers import FTPServer

root, port = sys.argv[1], int(sys.argv[2])
cert = sys.argv[3] if len(sys.argv) > 3 else None
authorizer = DummyAuthorizer()
authorizer.add_user("testuser", "test-pass-123", root, perm="elradfmwMT")
handler = TLS_FTPHandler if cert else FTPHandler
if cert:
    handler.certfile = cert
    handler.tls_control_required = True
    handler.tls_data_required = True
handler.authorizer = authorizer
handler.passive_ports = range(30000, 30100)
FTPServer(("127.0.0.1", port), handler).serve_forever()

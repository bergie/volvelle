#!/usr/bin/env python3
"""Tiny single-shot TCP echo server for the transport test: prints its
bound port, then echoes each connection's first 256 bytes back and
closes. SPDX-License-Identifier: EUPL-1.2"""
import socket
import sys

s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(("127.0.0.1", 0))
s.listen(4)
print(s.getsockname()[1], flush=True)
while True:
    c, _ = s.accept()
    got = 0
    while got < 256:
        d = c.recv(256 - got)
        if not d:
            break
        c.sendall(d)
        got += len(d)
    c.close()

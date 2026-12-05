/* Smoke test for the vendored RRCP library: an envelope round trip
 * through the codec (serialize → parseEnvelope → payload integrity),
 * plus the link to the Dacar archive. The deeper spool/sync conformance
 * stays in the upstream Unity suites; this checks the vendored build.
 * SPDX-License-Identifier: EUPL-1.2
 */
#include "Rrcp.h"
#include "Rrcp/Envelope.h"
#include <cstdio>
#include <map>
#include <string>

int main()
{
	std::map<std::string, std::string> fields = {
	    { "v", "1" },
	    { "id", "019a4f12" },
	    { "grade", "G" },
	    { "src", "4d12e8a1b2c3d4e5f60718293a4b5c6d" },
	    { "dst", "8f3a1c9b2e4d7011aabbccddeeff0011" },
	    { "cap", "none" },
	    { "created", "1796426000" },
	    { "ttl", "3600" },
	    { "cmd", "echo" },
	    { "sha256", "" },
	};
	Rrcp::Bytes payload;
	for(char c : std::string("hello from volvelle"))
		payload.push_back((unsigned char)c);
	try {
		Rrcp::Envelope env(fields, payload);
		Rrcp::Bytes wire = env.serialize();
		Rrcp::Envelope back = Rrcp::parseEnvelope(wire);
		std::string expected = "hello from volvelle";
		bool ok = back.payload.size() == expected.size()
		    && back.id() == "019a4f12" && back.grade() == "G" && back.cmd() == "echo";
		for(size_t i = 0; ok && i < expected.size(); i++)
			ok = back.payload[i] == (unsigned char)expected[i];
		printf(ok ? "rrcp-smoke: all green\n" : "rrcp-smoke: MISMATCH\n");
		return ok ? 0 : 1;
	} catch(const std::exception &e) {
		printf("rrcp-smoke: FAIL (%s)\n", e.what());
		return 1;
	}
}

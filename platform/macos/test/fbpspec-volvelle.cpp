/* Volvelle cross-runtime fbp-spec runner (C++/MicroFlo variant).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Runs the shared volvelle component suites (components/suites/<group>/)
 * against the compiled-in MicroFlo components — the same JSON files the
 * web platform's JS runner executes (docs/components.md §10). Suites stay
 * filesystem-free; the environment-bound behaviour is covered by
 * runner-specific tests (the storage-native target here, the
 * platform/web/test/storage.test.mjs equivalent on the JS side).
 *
 * Usage: fbpspec-volvelle <suites-dir>
 */
#include "microflo/microflo.h"
#include "components/components.hpp"
#include "Runner.hpp"

#include <cstdio>
#include <dirent.h>
#include <sys/stat.h>
#include <string>
#include <vector>

extern bool registerVolvelleComponents(ComponentRegistry &registry);

static bool dirExists(const char *path)
{
	struct stat st;
	return stat(path, &st) == 0 && S_ISDIR(st.st_mode);
}

int main(int argc, char **argv)
{
	if (argc < 2) {
		fprintf(stderr, "usage: %s <suites-dir>\n", argv[0]);
		return 2;
	}
	const std::string suiteDir = argv[1];
	if (!dirExists(suiteDir.c_str())) {
		fprintf(stderr, "fbp-spec: suite directory %s not found\n", suiteDir.c_str());
		return 2;
	}

	ComponentRegistry registry;
	if (!registerVolvelleComponents(registry)) {
		fprintf(stderr, "fbp-spec: component registration failed\n");
		return 2;
	}

	// Discover <dir>/<group>/<Component>.json
	std::vector<std::string> suites;
	{
		DIR *dir = opendir(suiteDir.c_str());
		if (!dir) {
			return 2;
		}
		struct dirent *group = 0;
		while ((group = readdir(dir)) != 0) {
			const std::string name = group->d_name;
			if (name == "." || name == "..") {
				continue;
			}
			const std::string groupDir = suiteDir + "/" + name;
			if (!dirExists(groupDir.c_str())) {
				continue;
			}
			DIR *gd = opendir(groupDir.c_str());
			if (!gd) {
				continue;
			}
			struct dirent *entry = 0;
			while ((entry = readdir(gd)) != 0) {
				const std::string file = entry->d_name;
				if (file.length() > 5 && file.substr(file.length() - 5) == ".json") {
					suites.push_back(groupDir + "/" + file);
				}
			}
			closedir(gd);
		}
		closedir(dir);
	}
	if (suites.empty()) {
		printf("fbp-spec: no suites found under %s, skipping\n", suiteDir.c_str());
		return 0;
	}

	FbpSpec::Runner runner(registry);
	for (const std::string &suite : suites) {
		FILE *f = fopen(suite.c_str(), "rb");
		if (!f) {
			continue;
		}
		fseek(f, 0, SEEK_END);
		const long size = ftell(f);
		fseek(f, 0, SEEK_SET);
		std::vector<char> buf(size + 1);
		const size_t len = fread(buf.data(), 1, size, f);
		fclose(f);
		buf[len] = '\0';
		JsonDocument doc;
		if (!deserializeJson(doc, buf.data(), len)) {
			runner.currentComponent_ = doc["component"] | (const char *)0;
		}
		runner.runSuiteFile(suite.c_str());
	}

	printf("fbp-spec: %d passed, %d failed (%d suites)\n",
	       runner.passed, runner.failures, (int)suites.size());
	return runner.failures > 0 ? 1 : 0;
}

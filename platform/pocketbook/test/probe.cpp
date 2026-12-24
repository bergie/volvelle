/* Phase-0 compile probe: the vendored core's real requirement — C++1z
   language mode on GCC 6.3-era libstdc++ (no C++17 library headers; verified
   against vendor/microflo, vendor/microReticulum, vendor/Crypto). */
#include <memory>
#include <string>
#include <vector>

struct P {
	int x;
};

static int
count(const std::vector<std::string> &v)
{
	int n = 0;
	for (const auto &s : v)
		n += (int)s.size();
	return n;
}

int
main(void)
{
	auto p = std::make_unique<P>();
	p->x = 3;
	std::string s = "probe";
	std::vector<std::string> v{"a", "bb", "ccc"};
	return p->x + (int)s.size() + count(v) - 14; /* 0 on success */
}

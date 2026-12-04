Vendored from https://github.com/attermann/Crypto
Commit: 984dc891330986c302a86c4e312d4f5abcc28359 (the 0.4.0+sha revision
MicroFlo's CMake/PlatformIO pins resolve to; the same lockstep pin the
Dacar C++ / microReticulum stack uses)
License: see upstream (CryptoLib, MIT)

Only the SHA-256 subset MicroFlo's runtime needs is vendored
(Crypto.cpp, Hash.cpp, RNG.cpp, SHA256.cpp + headers), matching the
upstream MicroFloCrypto static-library file list.

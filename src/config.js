// Asena relay + friends server address (the backup name next to music.asenatools.com).
// Override with the ASENA_RELAY_HOST environment variable. The Android app, vps/ and build/site/*.html keep their own copy.
"use strict";
const RELAY_HOST = process.env.ASENA_RELAY_HOST || "187-127-210-187.sslip.io";
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
module.exports = { RELAY_HOST, RELAY_HOST_RE: reEsc(RELAY_HOST) };

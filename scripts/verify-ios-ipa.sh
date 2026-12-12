#!/usr/bin/env bash
set -euo pipefail

IPA_PATH="${1:-}"
REPORT_PATH="${2:-ipa-verification-report.txt}"

if [ -z "$IPA_PATH" ] || [ ! -f "$IPA_PATH" ]; then
  echo "Usage: $0 <path-to-unsigned.ipa> [output-report.txt]" >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

ERRORS=0
WARNINGS=0
REPORT_LINES=()

log_pass() {
  echo "[PASS] $1"
  REPORT_LINES+=("[PASS] $1")
}

log_warn() {
  echo "[WARN] $1" >&2
  REPORT_LINES+=("[WARN] $1")
  WARNINGS=$((WARNINGS + 1))
}

log_fail() {
  echo "[FAIL] $1" >&2
  REPORT_LINES+=("[FAIL] $1")
  ERRORS=$((ERRORS + 1))
}

echo "Verifying unsigned iOS IPA: $IPA_PATH"
unzip -q "$IPA_PATH" -d "$WORK_DIR"

# 1. Exactly one Payload/*.app exists
APP_BUNDLES=()
while IFS= read -r -d '' app_dir; do
  APP_BUNDLES+=("$app_dir")
done < <(find "$WORK_DIR/Payload" -maxdepth 1 -name '*.app' -type d -print0 2>/dev/null)

if [ "${#APP_BUNDLES[@]}" -ne 1 ]; then
  log_fail "Expected exactly 1 Payload/*.app bundle, found ${#APP_BUNDLES[@]}"
  APP_DIR=""
else
  APP_DIR="${APP_BUNDLES[0]}"
  log_pass "Found single app bundle: $(basename "$APP_DIR")"
fi

if [ -n "$APP_DIR" ]; then
  INFO_PLIST="$APP_DIR/Info.plist"

  # 2. Validate Info.plist and extract metadata
  if [ ! -f "$INFO_PLIST" ]; then
    log_fail "Info.plist missing inside $(basename "$APP_DIR")"
  elif plutil -lint "$INFO_PLIST" >/dev/null 2>&1; then
    log_pass "Info.plist is valid (plutil -lint)"
  else
    log_fail "Info.plist failed plutil -lint"
  fi

  read_plist() {
    /usr/libexec/PlistBuddy -c "Print :$1" "$INFO_PLIST" 2>/dev/null || true
  }

  BUNDLE_ID="$(read_plist CFBundleIdentifier)"
  SHORT_VERSION="$(read_plist CFBundleShortVersionString)"
  EXECUTABLE_NAME="$(read_plist CFBundleExecutable)"
  MIN_OS_VERSION="$(read_plist MinimumOSVersion)"
  SUPPORTED_PLATFORMS="$(read_plist CFBundleSupportedPlatforms)"
  DT_PLATFORM_NAME="$(read_plist DTPlatformName)"
  BG_MODES="$(read_plist UIBackgroundModes)"

  REPORT_LINES+=("Metadata: CFBundleIdentifier=${BUNDLE_ID:-<missing>}")
  REPORT_LINES+=("Metadata: CFBundleShortVersionString=${SHORT_VERSION:-<missing>}")
  REPORT_LINES+=("Metadata: CFBundleExecutable=${EXECUTABLE_NAME:-<missing>}")
  REPORT_LINES+=("Metadata: MinimumOSVersion=${MIN_OS_VERSION:-<missing>}")
  REPORT_LINES+=("Metadata: DTPlatformName=${DT_PLATFORM_NAME:-<missing>}")

  # 3. Platform must be iPhoneOS (never iPhoneSimulator)
  if echo "$SUPPORTED_PLATFORMS" | grep -qi "iPhoneSimulator" || echo "$DT_PLATFORM_NAME" | grep -qi "iphonesimulator"; then
    log_fail "IPA targets iPhoneSimulator instead of physical device (CFBundleSupportedPlatforms=$SUPPORTED_PLATFORMS, DTPlatformName=$DT_PLATFORM_NAME)"
  elif echo "$SUPPORTED_PLATFORMS" | grep -q "iPhoneOS" || echo "$DT_PLATFORM_NAME" | grep -qi "iphoneos"; then
    log_pass "Target platform is physical iPhoneOS"
  else
    log_fail "Could not confirm iPhoneOS platform in Info.plist (CFBundleSupportedPlatforms=$SUPPORTED_PLATFORMS, DTPlatformName=$DT_PLATFORM_NAME)"
  fi

  # 4. Executable exists and is arm64 + PLATFORM_IOS (not simulator / x86_64)
  EXEC_PATH="$APP_DIR/$EXECUTABLE_NAME"
  if [ -z "$EXECUTABLE_NAME" ] || [ ! -f "$EXEC_PATH" ]; then
    log_fail "Executable not found at $EXEC_PATH"
  else
    LIPO_OUT="$(lipo -info "$EXEC_PATH" 2>&1 || true)"
    OTOOL_OUT="$(otool -l "$EXEC_PATH" 2>&1 || true)"

    if echo "$LIPO_OUT" | grep -qw "x86_64"; then
      log_fail "Executable contains x86_64 simulator slice: $LIPO_OUT"
    elif echo "$LIPO_OUT" | grep -qw "arm64"; then
      log_pass "Executable architecture confirmed arm64 ($LIPO_OUT)"
    else
      log_fail "Executable missing arm64 architecture ($LIPO_OUT)"
    fi

    if echo "$OTOOL_OUT" | grep -q "PLATFORM_IOSSIMULATOR" || echo "$OTOOL_OUT" | grep -q "LC_VERSION_MIN_IPHONEOS_SIMULATOR"; then
      log_fail "Mach-O load commands indicate PLATFORM_IOSSIMULATOR"
    elif echo "$OTOOL_OUT" | grep -Eq "platform (2|IOS|PLATFORM_IOS)" || echo "$OTOOL_OUT" | grep -q "LC_VERSION_MIN_IPHONEOS"; then
      log_pass "Mach-O load commands confirmed PLATFORM_IOS"
    else
      log_fail "Could not confirm PLATFORM_IOS in otool -l output"
    fi
  fi

  # 5. Embedded Release JS bundle check
  JS_BUNDLE="$APP_DIR/main.jsbundle"
  if [ -s "$JS_BUNDLE" ]; then
    JS_SIZE="$(wc -c < "$JS_BUNDLE" | tr -d ' ')"
    log_pass "Embedded main.jsbundle found (${JS_SIZE} bytes)"
  else
    log_fail "main.jsbundle is missing or empty inside $(basename "$APP_DIR")"
  fi

  # 6. Background audio capability check
  if echo "$BG_MODES" | grep -qw "audio"; then
    log_pass "UIBackgroundModes includes audio"
  else
    log_fail "UIBackgroundModes does not include 'audio' (found: ${BG_MODES:-<none>})"
  fi

  # 7. Unsigned cleanliness & paid-only entitlements scan
  SIG_COUNT="$(find "$WORK_DIR/Payload" -name '_CodeSignature' -type d | wc -l | tr -d ' ')"
  PROV_COUNT="$(find "$WORK_DIR/Payload" -name 'embedded.mobileprovision' -type f | wc -l | tr -d ' ')"

  if [ "$SIG_COUNT" -eq 0 ] && [ "$PROV_COUNT" -eq 0 ]; then
    log_pass "No stray _CodeSignature or embedded.mobileprovision found (clean unsigned IPA)"
  else
    log_fail "Found leftover signing files (_CodeSignature=$SIG_COUNT, embedded.mobileprovision=$PROV_COUNT)"
  fi

  PAID_ENTITLEMENTS=(
    "aps-environment"
    "com.apple.developer.associated-domains"
    "com.apple.security.application-groups"
    "com.apple.developer.applesignin"
  )

  ENT_FILES=()
  while IFS= read -r -d '' ent_file; do
    ENT_FILES+=("$ent_file")
  done < <(find "$APP_DIR" -name '*.entitlements' -type f -print0 2>/dev/null)

  FOUND_RESTRICTED=0
  for ent_file in ${ENT_FILES[@]+"${ENT_FILES[@]}"}; do
    for restricted in "${PAID_ENTITLEMENTS[@]}"; do
      if grep -q "$restricted" "$ent_file" 2>/dev/null; then
        log_warn "Restricted/paid Apple Developer entitlement '$restricted' found in $(basename "$ent_file") — may fail re-signing with free Apple ID in SideStore"
        FOUND_RESTRICTED=1
      fi
    done
  done

  if [ "$FOUND_RESTRICTED" -eq 0 ]; then
    log_pass "No paid-only entitlements detected (SideStore free Apple ID friendly)"
  fi
fi

# 8. Write verification report
mkdir -p "$(dirname "$REPORT_PATH")"
{
  echo "=== Auditeca iOS Unsigned IPA Verification Report ==="
  echo "IPA: $IPA_PATH"
  echo "Size: $(wc -c < "$IPA_PATH" | tr -d ' ') bytes"
  echo "Date (UTC): $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "Errors: $ERRORS | Warnings: $WARNINGS"
  echo "-----------------------------------------------------"
  for line in ${REPORT_LINES[@]+"${REPORT_LINES[@]}"}; do
    echo "$line"
  done
} > "$REPORT_PATH"

if [ "$ERRORS" -gt 0 ]; then
  echo "Verification FAILED with $ERRORS error(s)." >&2
  exit 1
fi

echo "Verification PASSED ($WARNINGS warning(s)). Report saved to $REPORT_PATH"
exit 0

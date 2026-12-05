#!/bin/bash

# Installs the non-npm tooling `npm run lint` depends on: shellcheck, yamllint,
# shfmt, tflint and terraform. Needed on ephemeral machines (Claude Code remote
# sessions, fresh CI-like containers) where only Node.js is preinstalled; the
# devcontainer image already bakes these in.
#
# terraform and tflint are pinned to the versions .github/workflows/test.yml
# installs so local lint results match CI. Requires root (apt-get, /usr/local/bin).

set -euo pipefail

TFLINT_VERSION=${TFLINT_VERSION:-"v0.66.0"}
TERRAFORM_VERSION=${TERRAFORM_VERSION:-"1.17.2"}

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
TFLINT_CONFIG="${SCRIPT_DIR}/../terraform/.tflint.hcl"
TFLINT_PLUGIN_ROOT=${TFLINT_PLUGIN_DIR:-"${HOME}/.tflint.d/plugins"}

TMP_DIR=$(mktemp -d)
trap 'rm -rf "${TMP_DIR}"' EXIT

# Both print nothing when the tool is absent, and the version in the same
# spelling as its pin above.
tflint_installed_version() {
	tflint --version 2>/dev/null | awk 'NR == 1 { print "v" $NF }' || true
}

terraform_installed_version() {
	terraform version 2>/dev/null | awk 'NR == 1 { sub(/^v/, "", $2); print $2 }' || true
}

echo "Installing development tools..."

echo "  - shellcheck, shfmt, yamllint, unzip (apt)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y --no-install-recommends shellcheck shfmt yamllint unzip

# A tool found at another version is replaced rather than kept. A machine
# restored from an earlier image already has both, so keeping whatever is
# there would leave it on the old pins for good while reporting success.
installed_tflint=$(tflint_installed_version)
if [ "${installed_tflint}" = "${TFLINT_VERSION}" ]; then
	echo "  - tflint ${TFLINT_VERSION} already installed"
else
	echo "  - tflint ${TFLINT_VERSION}${installed_tflint:+ (replacing ${installed_tflint})}"
	curl -fsSL -o "${TMP_DIR}/tflint.zip" \
		"https://github.com/terraform-linters/tflint/releases/download/${TFLINT_VERSION}/tflint_linux_amd64.zip"
	unzip -o -q "${TMP_DIR}/tflint.zip" -d /usr/local/bin
	chmod +x /usr/local/bin/tflint
fi

installed_terraform=$(terraform_installed_version)
if [ "${installed_terraform}" = "${TERRAFORM_VERSION}" ]; then
	echo "  - terraform ${TERRAFORM_VERSION} already installed"
else
	echo "  - terraform ${TERRAFORM_VERSION}${installed_terraform:+ (replacing ${installed_terraform})}"
	curl -fsSL -o "${TMP_DIR}/terraform.zip" \
		"https://releases.hashicorp.com/terraform/${TERRAFORM_VERSION}/terraform_${TERRAFORM_VERSION}_linux_amd64.zip"
	unzip -o -q "${TMP_DIR}/terraform.zip" -d /usr/local/bin
	chmod +x /usr/local/bin/terraform
fi

# Plugins are unpacked straight from their GitHub release assets instead of via
# `tflint --init`, whose installer resolves releases through the api.github.com
# REST API. That host is reachable from a Claude Code on the web session, but its
# API access is scoped to the repositories attached to the session, so a
# third-party ruleset repo answers 403. Release *asset* downloads (used for
# tflint itself above) carry no such scope. Versions are read from
# terraform/.tflint.hcl so the pins live in exactly one place.
#
# The plugins land under $HOME, so lint must later run as the same user that
# ran this script; pass TFLINT_PLUGIN_DIR to install somewhere shared instead.
echo "  - tflint plugins"
tflint_plugins=$(awk '
	/^plugin "/ { name = $2; gsub(/"/, "", name); version = ""; next }
	name != "" && $1 == "version" { version = $3; gsub(/"/, "", version); next }
	name != "" && /^}/ { if (version != "") print name, version; name = "" }
' "${TFLINT_CONFIG}")

while read -r plugin_name plugin_version; do
	plugin_dir="${TFLINT_PLUGIN_ROOT}/github.com/terraform-linters/tflint-ruleset-${plugin_name}/${plugin_version}"
	plugin_bin="${plugin_dir}/tflint-ruleset-${plugin_name}"
	if [ -x "${plugin_bin}" ]; then
		echo "      ${plugin_name} ${plugin_version} already installed"
		continue
	fi
	echo "      ${plugin_name} ${plugin_version}"
	curl -fsSL -o "${TMP_DIR}/ruleset-${plugin_name}.zip" \
		"https://github.com/terraform-linters/tflint-ruleset-${plugin_name}/releases/download/v${plugin_version}/tflint-ruleset-${plugin_name}_linux_amd64.zip"
	mkdir -p "${plugin_dir}"
	unzip -o -q "${TMP_DIR}/ruleset-${plugin_name}.zip" -d "${plugin_dir}"
	chmod +x "${plugin_bin}"
done <<<"${tflint_plugins}"

echo ""
echo "Installed versions:"
shellcheck --version | grep version: | tail -1
yamllint --version
shfmt --version
terraform version | head -1

# The binaries above go to /usr/local/bin. A copy earlier on PATH would keep
# winning, and lint would run on it without anything saying so.
if [ "$(tflint_installed_version)" != "${TFLINT_VERSION}" ] ||
	[ "$(terraform_installed_version)" != "${TERRAFORM_VERSION}" ]; then
	echo "tflint or terraform on PATH is not the pinned version; another install shadows /usr/local/bin" >&2
	exit 1
fi

# --chdir makes tflint read terraform/.tflint.hcl. A missing plugin does not fail
# `tflint --version`; it just omits that ruleset's line, so the bootstrap would
# exit 0 and the breakage would only surface later at `npm run lint`. Assert every
# configured ruleset is listed instead.
tflint_version_output=$(tflint --chdir="${SCRIPT_DIR}/../terraform" --version)
echo "${tflint_version_output}"
while read -r plugin_name plugin_version; do
	if ! grep -qF "ruleset.${plugin_name} (${plugin_version})" <<<"${tflint_version_output}"; then
		echo "tflint did not load ruleset ${plugin_name} ${plugin_version}" >&2
		exit 1
	fi
done <<<"${tflint_plugins}"

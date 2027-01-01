"""Verify the native Metro port in a disposable Android package's AAPT dump."""

import argparse
from pathlib import Path
import re


PORT_RESOURCE = re.compile(
    r"\s*resource\s+0x[0-9a-fA-F]+\s+"
    r"(?P<package>[^\s:]+):integer/react_native_dev_server_port:\s*(?P<value>.*)"
)
TYPED_VALUE = re.compile(r"t=(0x[0-9a-fA-F]+)\s+d=(0x[0-9a-fA-F]+)(?:\s|$)")


def verify_metro_port(resources, package, expected_port):
    found = False
    for line in resources.splitlines():
        resource = PORT_RESOURCE.fullmatch(line)
        if resource is None or resource["package"] != package:
            continue
        # Each configuration has its own resource row. Inspect its typed value,
        # without reading display lines or entries for neighboring resources.
        found = True
        value = TYPED_VALUE.match(resource["value"])
        if value is None or int(value[1], 16) != 0x10:
            raise ValueError(f"Native Metro port is not an integer for {package}")
        if int(value[2], 16) != expected_port:
            raise ValueError(f"Native Metro port for {package} must be {expected_port}")
    if not found:
        raise ValueError(f"Native Metro port resource was not found for {package}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("resources", type=Path)
    parser.add_argument("package")
    parser.add_argument("expected_port", type=int)
    args = parser.parse_args()
    try:
        verify_metro_port(
            args.resources.read_text(encoding="utf8"), args.package, args.expected_port
        )
    except ValueError as error:
        raise SystemExit(str(error)) from None
    print(f"Verified native Metro port {args.expected_port} for {args.package}")


if __name__ == "__main__":
    main()

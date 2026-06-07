# agent/agent.spec
# ─────────────────────────────────────────────────────────────────────────────
# PyInstaller spec for DNS Sentinel Agent
#
# Build:
#   cd ~/DNSTunneling
#   source venv/bin/activate
#   pyinstaller agent/agent.spec
#
# Output: agent/dist/dns-sentinel-agent  (single ELF binary, ~15–25 MB)
# ─────────────────────────────────────────────────────────────────────────────

import sys
import os
from pathlib import Path

block_cipher = None

# SPECPATH is set by PyInstaller to the directory containing this spec file.
# Since spec lives at agent/agent.spec, SPECPATH == ~/DNSTunneling/agent/
# Use it for all paths so the spec works regardless of CWD.
AGENT_DIR = Path(SPECPATH)             # ~/DNSTunneling/agent/
PROJECT_ROOT = AGENT_DIR.parent        # ~/DNSTunneling/

# ── Scapy hidden imports ───────────────────────────────────────────────────────
# PyInstaller's static analysis cannot follow scapy's dynamic layer loading.
# We must enumerate every layer the agent might touch at runtime.
# Erring on the side of inclusion — extra modules add ~1 MB, missing ones crash.

SCAPY_HIDDEN = [
    # Core layers used directly by agent.py
    "scapy.layers.dns",
    "scapy.layers.inet",
    "scapy.layers.inet6",
    "scapy.layers.l2",

    # Platform capture backends — all included; scapy selects at runtime
    "scapy.arch.linux",
    "scapy.arch.linux.rtnetlink",
    "scapy.arch.unix",
    "scapy.arch.common",
    "scapy.arch.libpcap",

    # Scapy internals loaded dynamically
    "scapy.all",
    "scapy.data",
    "scapy.config",
    "scapy.interfaces",
    "scapy.supersocket",
    "scapy.sendrecv",
    "scapy.packet",
    "scapy.fields",
    "scapy.base_classes",
    "scapy.compat",
    "scapy.error",
    "scapy.plist",
    "scapy.route",
    "scapy.route6",
    "scapy.volatile",
    "scapy.utils",
    "scapy.utils6",
    "scapy.ansmachine",
    "scapy.automaton",
    "scapy.themes",

    # Additional layers sniff() may reference during filter setup
    "scapy.layers.dhcp",
    "scapy.layers.ntp",
    "scapy.layers.netbios",
    "scapy.layers.sctp",
    "scapy.layers.pptp",
    "scapy.layers.tftp",
    "scapy.layers.llmnr",

    # dotenv
    "dotenv",

    # requests internals often missed
    "requests",
    "requests.adapters",
    "requests.auth",
    "requests.cookies",
    "requests.exceptions",
    "requests.hooks",
    "requests.models",
    "requests.sessions",
    "requests.structures",
    "requests.utils",
    "urllib3",
    "urllib3.contrib",
    "urllib3.util",
    "charset_normalizer",
    "certifi",
    "idna",

    # stdlib modules that get missed in some PyInstaller versions
    "hmac",
    "hashlib",
    "queue",
    "signal",
    "threading",
    "json",
    "logging",
    "logging.handlers",
    "argparse",
]

a = Analysis(
    [str(AGENT_DIR / "agent.py")],   # absolute path — no CWD ambiguity
    pathex=[str(PROJECT_ROOT)],       # project root on sys.path
    binaries=[],
    datas=[
        # Bundle .env.example so operators know what vars to set.
        (str(AGENT_DIR / ".env.example"), "."),
    ],
    hiddenimports=SCAPY_HIDDEN,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        # Things scapy imports but the agent never needs — shrinks binary
        "matplotlib",
        "numpy",
        "PIL",
        "tk",
        "tkinter",
        "_tkinter",
        "PyQt5",
        "wx",
        "gi",
        "cryptography",     # agent doesn't use TLS itself (requests handles it)
        "IPython",
        "notebook",
        "jupyter",
        "pytest",
        "setuptools",
        "distutils",
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(
    a.pure,
    a.zipped_data,
    cipher=block_cipher,
)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name="dns-sentinel-agent",      # binary name
    debug=False,
    bootloader_ignore_signals=False,
    strip=True,                     # strip debug symbols — reduces size ~20%
    upx=False,                      # UPX can break scapy's ctypes; keep off
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,                   # agent is a CLI daemon — no GUI
    disable_windowed_traceback=False,
    target_arch=None,               # native arch of build machine
    codesign_identity=None,
    entitlements_file=None,
)

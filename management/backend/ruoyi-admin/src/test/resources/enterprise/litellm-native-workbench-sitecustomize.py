"""Preload only the isolated uvicorn process, never Python probes or schema initialization."""
import sys

if sys.orig_argv[1:3] == ["-m", "uvicorn"]:
    from workbench import install_cli_fixture
    install_cli_fixture()

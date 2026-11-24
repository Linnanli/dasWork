from argparse import ArgumentParser, Namespace
from asyncio import run
from sys import stderr, stdin, stdout
from typing import TYPE_CHECKING, Final

from psycopg import Error
from redis.exceptions import RedisError

from .schema import run_schema

if TYPE_CHECKING:
    from .cutover import Direction


class Commands(Namespace):
    initialize_schema: bool
    smoke_hook: bool
    ledger_cutover: "Direction | None"
    apply: bool


def main() -> int:
    parser: Final = ArgumentParser(prog="python -m daswork_enterprise")
    commands: Final = parser.add_mutually_exclusive_group(required=True)
    commands.add_argument("--initialize-schema", action="store_true")
    commands.add_argument("--check-schema", action="store_true")
    commands.add_argument("--smoke-hook", action="store_true")
    commands.add_argument("--ledger-cutover", choices=("upgrade", "rollback"))
    parser.add_argument("--apply", action="store_true", help="apply the cutover snapshot read from stdin")
    args: Final = parser.parse_args(namespace=Commands())
    if args.apply and args.ledger_cutover is None:
        parser.error("--apply requires --ledger-cutover")
    try:
        if args.ledger_cutover is not None:
            from .cutover import CutoverError, Snapshot, run_cutover

            try:
                expected: Final = Snapshot.model_validate_json(stdin.read()) if args.apply else None
                snapshot: Final = run_cutover(args.ledger_cutover, expected)
            except CutoverError as exc:
                stderr.write(f"Daswork 账务交接失败：{exc}\n")
                return 1
            stdout.write(snapshot.model_dump_json(indent=2) + "\n")
        elif args.smoke_hook:
            from .security import smoke_hook

            run(smoke_hook())
            stdout.write("DENIED\n")
        else:
            run_schema(args.initialize_schema)
    except (Error, KeyError, OSError, RedisError, ValueError) as exc:
        stderr.write(f"Daswork startup check failed ({type(exc).__name__})\n")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

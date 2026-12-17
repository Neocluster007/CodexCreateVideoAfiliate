"""Explicit live CLI smoke test. Uses tokens. No account or login changes."""

import json

from factory.codex import execute, inspect_cli
from factory.director import SAMPLE, make_prompt, parse_subs, validate


def main():
    cli = inspect_cli()
    if not cli["ready"]:
        raise SystemExit(cli["error"])
    models = cli["models"]
    model = "gpt-6.2-sol" if "gpt-6.2-sol" in models else next(iter(models))
    rows = parse_subs(SAMPLE.read_text(encoding="utf8"))
    usage = {}
    plan = validate(execute(make_prompt(rows, 3), model, on_usage=usage.update), rows, 3)
    if len(plan["highlights"]) < 2:
        raise ValueError("Expected multiple highlights")
    print(
        json.dumps(
            {"model": model, "version": cli["version"], "plan": plan, "usage": usage},
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()

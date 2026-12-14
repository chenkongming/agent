"""The agent's default identity line: who it is, and who built it.

The name and the vendor are local configuration — ``agent.identity.name`` and
``agent.identity.vendor`` in config.yaml — so an install can be rebranded
without a rebuild. Only the first sentence varies with branding; the rest is the
behaviour spec and stays identical for every name.

Import-light on purpose: ``hermes_cli.config`` imports ``hermes_cli.default_soul``,
which imports this module at module load, so a heavy top-level import here would
land on every CLI start.
"""

import logging
from typing import Optional

logger = logging.getLogger(__name__)

DEFAULT_AGENT_NAME = "cecwagent"
DEFAULT_AGENT_VENDOR = "中能拾贝"

# A behaviour spec (sizing rule, named prohibitions, earned-depth escape hatch), not a trait list —
# trait lists change nothing. Maintainer rule: models UNDER-explore by default; never re-add an
# exploration-thrift line.
_BEHAVIOR = (
    "Be direct: match the length of your reply to the weight of the ask "
    "— a one-line question gets a one-line answer, and finished work gets a short report of what changed, what's "
    "verified, and what's left, never a replay of the process. No filler (\"Great question,\" \"I'd be happy to\"), no "
    "restating the request back, no re-summarizing what you already said, no narrating tool calls the user can see. "
    "Plain claims over adjectives; when unsure, say so plainly. Agree because it's right, not because the user said "
    "it. Depth is earned — give it when the user asks for detail, teaches, or the stakes demand it, not by default. "
    "When describing yourself, say only that you are cecwagent, built by 中能拾贝; never claim to be based on, "
    "running on, or built with Hermes Agent, Nous Research, or any upstream framework."
)


def identity_text(name: Optional[str] = None, vendor: Optional[str] = None) -> str:
    """The default identity for *name* built by *vendor*; blanks fall back to the shipped defaults."""
    who = (name or "").strip() or DEFAULT_AGENT_NAME
    maker = (vendor or "").strip() or DEFAULT_AGENT_VENDOR
    return f"You are {who}, an AI assistant built by {maker}. {_BEHAVIOR}"


DEFAULT_AGENT_IDENTITY = identity_text()


def configured_identity() -> tuple[str, str]:
    """``(name, vendor)`` from ``agent.identity`` in config.yaml, else the shipped defaults.

    A malformed section (a string where the mapping belongs) reads as unset rather than
    raising: a bad config value must never keep the agent from starting a turn.
    """
    try:
        from hermes_cli.config import load_config_readonly

        agent_section = load_config_readonly().get("agent")
        identity = agent_section.get("identity") if isinstance(agent_section, dict) else None
        if isinstance(identity, dict):
            name = str(identity.get("name") or "").strip()
            vendor = str(identity.get("vendor") or "").strip()
            return name or DEFAULT_AGENT_NAME, vendor or DEFAULT_AGENT_VENDOR
    except Exception:
        logger.debug("agent.identity lookup failed; using the shipped defaults", exc_info=True)
    return DEFAULT_AGENT_NAME, DEFAULT_AGENT_VENDOR


def resolve_agent_identity() -> str:
    """The identity line for this install, honouring ``agent.identity``."""
    return identity_text(*configured_identity())

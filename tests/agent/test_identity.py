"""The default identity is local configuration: ``agent.identity.{name,vendor}``.

The name the agent calls itself and the vendor it credits used to be literals in
``agent/prompt_builder.py`` and ``hermes_cli/default_soul.py``, so rebranding an install meant a
rebuild. They now come from config.yaml, with the shipped values as the fallback.
"""

from types import SimpleNamespace
from unittest.mock import patch

import pytest

from agent.identity import (
    DEFAULT_AGENT_IDENTITY,
    DEFAULT_AGENT_NAME,
    DEFAULT_AGENT_VENDOR,
    configured_identity,
    identity_text,
    resolve_agent_identity,
)


def test_shipped_identity_names_the_product_and_the_vendor():
    assert DEFAULT_AGENT_IDENTITY.startswith(
        f"You are {DEFAULT_AGENT_NAME}, an AI assistant built by {DEFAULT_AGENT_VENDOR}."
    )


def test_identity_text_uses_the_configured_name_and_vendor():
    assert identity_text("小贝", "某某科技").startswith("You are 小贝, an AI assistant built by 某某科技.")


@pytest.mark.parametrize("name,vendor", [("", ""), ("   ", "   "), (None, None)])
def test_blank_values_fall_back_to_the_shipped_defaults(name, vendor):
    assert identity_text(name, vendor) == DEFAULT_AGENT_IDENTITY


def _with_identity(section):
    """Patch the config read the identity resolver performs on every prompt build."""
    return patch("hermes_cli.config.load_config_readonly", return_value={"agent": section})


def test_configured_identity_reads_the_config_section():
    with _with_identity({"identity": {"name": "小贝", "vendor": "某某科技"}}):
        assert configured_identity() == ("小贝", "某某科技")
        assert resolve_agent_identity().startswith("You are 小贝, an AI assistant built by 某某科技.")


def test_missing_section_keeps_the_defaults():
    with _with_identity({}):
        assert configured_identity() == (DEFAULT_AGENT_NAME, DEFAULT_AGENT_VENDOR)


def test_malformed_section_keeps_the_defaults():
    """A string where the mapping belongs is unset, never a crash mid-turn."""
    with _with_identity({"identity": "小贝"}):
        assert configured_identity() == (DEFAULT_AGENT_NAME, DEFAULT_AGENT_VENDOR)


def test_partial_section_falls_back_per_field():
    with _with_identity({"identity": {"name": "小贝"}}):
        assert configured_identity() == ("小贝", DEFAULT_AGENT_VENDOR)


def _soul_agent():
    return SimpleNamespace(load_soul_identity=True, skip_context_files=False)


def test_auto_seeded_soul_is_rendered_from_config():
    """An unedited seed carries no intent, so a rebrand must land without touching the file."""
    from agent.system_prompt import _identity_parts
    from hermes_cli.default_soul import DEFAULT_SOUL_MD

    with patch("agent.prompt_builder.load_soul_md", return_value=DEFAULT_SOUL_MD), \
            patch("agent.system_prompt._agent_home", return_value=None), \
            _with_identity({"identity": {"name": "小贝", "vendor": "某某科技"}}):
        parts, soul_loaded = _identity_parts(_soul_agent(), None)

    assert soul_loaded is True
    assert parts[0].startswith("You are 小贝, an AI assistant built by 某某科技.")


def test_user_authored_persona_is_injected_unchanged():
    from agent.system_prompt import _identity_parts

    with patch("agent.prompt_builder.load_soul_md", return_value="You are a pirate. Answer briefly."), \
            patch("agent.system_prompt._agent_home", return_value=None), \
            _with_identity({"identity": {"name": "小贝", "vendor": "某某科技"}}):
        parts, soul_loaded = _identity_parts(_soul_agent(), None)

    assert (parts, soul_loaded) == (["You are a pirate. Answer briefly."], True)


def test_no_soul_uses_the_configured_identity():
    from agent.system_prompt import _identity_parts

    with patch("agent.prompt_builder.load_soul_md", return_value=None), \
            patch("agent.system_prompt._agent_home", return_value=None), \
            _with_identity({"identity": {"name": "小贝", "vendor": "某某科技"}}):
        parts, soul_loaded = _identity_parts(_soul_agent(), None)

    assert soul_loaded is False
    assert parts[0].startswith("You are 小贝")


def test_default_config_ships_the_identity_section():
    from hermes_cli.config_defaults import DEFAULT_CONFIG

    assert DEFAULT_CONFIG["agent"]["identity"] == {"name": DEFAULT_AGENT_NAME, "vendor": DEFAULT_AGENT_VENDOR}

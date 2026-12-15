# SPDX-License-Identifier: AGPL-3.0-only
"""Netting core speech service (VOICE.md). Loopback only; core is its only client."""
from .app import create_app

__all__ = ["create_app"]

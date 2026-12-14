# SPDX-License-Identifier: AGPL-3.0-only
"""V4 transports. The real one is Pipecat's SmallWebRTC transport, imported only inside `make_transport` so the pipeline
and the cloud tests never load Pipecat or aiortc. Real WebRTC is a TESTER-NOTES.md host check (untested here)."""

NAMES = ("smallwebrtc",)


def make_transport(name, **options):
    if name not in NAMES:
        raise ValueError(f"unknown transport: {name!r}")
    try:
        from pipecat.transports.network.small_webrtc import SmallWebRTCTransport  # noqa: PLC0415 (lazy on purpose)
    except ImportError as e:
        raise RuntimeError("the smallwebrtc transport needs Pipecat (pip install 'pipecat-ai[webrtc]') on the host") from e
    return SmallWebRTCTransport(**options)

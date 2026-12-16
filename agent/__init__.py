"""Review PDF: optional local reader for the Desktop panel."""

from .pdf_reader import Reader


def register(ctx):
    if hasattr(ctx, "register_rpc") and hasattr(ctx, "request_client"):
        ctx.register_rpc("document", Reader(ctx.request_client))

"""The package's entry point: the flag's name, and a router with no route, because the list is worked out in the page from the result it is given."""
from fastapi import APIRouter

import extras.gather as gather


def test_the_flag_name_is_exported():
    assert gather.FLAG == "FEATURE_GATHER"


def test_the_router_has_no_routes():
    assert isinstance(gather.router, APIRouter)
    assert gather.router.routes == []

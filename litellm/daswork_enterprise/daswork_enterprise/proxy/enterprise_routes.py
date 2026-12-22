from fastapi import APIRouter
from fastapi.routing import APIRoute

from daswork_enterprise.proxy.management_endpoints.organization_endpoints import router


def build_organization_router(native: APIRouter) -> APIRouter:
    """Select the three DasWork handlers and keep the other routes and their dependencies."""
    routes = list(native.routes)
    for replacement in router.routes:
        if not isinstance(replacement, APIRoute):
            raise RuntimeError("The DasWork organization router must contain only API routes")
        matches = [
            index
            for index, route in enumerate(native.routes)
            if isinstance(route, APIRoute) and (route.path, route.methods) == (replacement.path, replacement.methods)
        ]
        if len(matches) != 1:
            raise RuntimeError(f"Expected one native organization route for {replacement.methods} {replacement.path}")
        routes[matches[0]] = replacement
    composed = APIRouter()
    composed.routes.extend(routes)
    return composed

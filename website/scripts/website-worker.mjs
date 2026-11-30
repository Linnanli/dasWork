// Match the Nginx response for removed API routes.
export default {
  fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/')) {
      return new Response('Not found', { status: 404 })
    }

    return env.ASSETS.fetch(request)
  }
}

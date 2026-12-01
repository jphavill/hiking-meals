def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_offline_api_documentation(client):
    assert client.get('/api/docs').status_code == 200
    spec = client.get('/api/openapi.json').json()
    assert '/api/trips/{trip_id}/summary' in spec['paths']
    assert '/api/imports/reconcile' in spec['paths']

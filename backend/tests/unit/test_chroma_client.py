from app.services import chroma_client


def test_chroma_persistent_collection_and_health():
    assert chroma_client.check_vector_store_health() is True

    collection = chroma_client.get_knowledge_collection()
    collection.upsert(
        ids=["chunk-1"],
        embeddings=[[0.1, 0.2, 0.3, 0.4]],
        documents=["FastAPI and ChromaDB persistence check"],
        metadatas=[{"document_id": "doc-1", "start_time": 0.0, "end_time": 5.0}],
    )

    result = collection.query(
        query_embeddings=[[0.1, 0.2, 0.3, 0.4]],
        n_results=1,
        where={"document_id": "doc-1"},
    )
    assert result["ids"] == [["chunk-1"]]

    # Re-create client pointing at same persist directory to confirm persistence
    chroma_client.reset_chroma_client()
    reloaded = chroma_client.get_knowledge_collection()
    assert reloaded.count() == 1


def test_chroma_health_returns_false_on_error(monkeypatch):
    monkeypatch.setattr(
        chroma_client,
        "get_chroma_client",
        lambda: (_ for _ in ()).throw(RuntimeError("chroma unavailable")),
    )
    assert chroma_client.check_vector_store_health() is False

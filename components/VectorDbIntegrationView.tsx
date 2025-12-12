import React, { useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { vectorDbApi } from '../services/api';

const VectorDbIntegrationView: React.FC = () => {
    const vectorDbConfig = useAppStore(state => state.config.vectorDb);
    const vectorDbStatus = useAppStore(state => state.vectorDbStatus);
    const updateConfig = useAppStore(state => state.updateConfig);
    const setVectorDbEnabled = useAppStore(state => state.setVectorDbEnabled);
    const setVectorDbCollectionSize = useAppStore(state => state.setVectorDbCollectionSize);
    const setVectorDbStatus = useAppStore(state => state.setVectorDbStatus);
    const [testStatus, setTestStatus] = useState<string | null>(null);
    const fieldIds = {
        enabled: 'vector-db-enabled',
        collection: 'vector-db-collection',
        host: 'vector-db-host',
        apiKey: 'vector-db-api-key',
        useTls: 'vector-db-use-tls',
        vectorSize: 'vector-db-vector-size',
    } as const;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name } = e.target;
        let parsedValue: any;
        if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') {
            parsedValue = e.target.checked;
        } else if (name === 'vectorSize') {
            const numericValue = parseInt(e.target.value, 10);
            if (Number.isFinite(numericValue) && numericValue > 0) {
                setVectorDbCollectionSize(numericValue);
            }
            return;
        } else {
            parsedValue = e.target.value;
        }
        updateConfig({ vectorDb: { ...vectorDbConfig, [name]: parsedValue } });
    };

    const handleTestConnection = async () => {
        try {
            setTestStatus('Testing connection and ensuring collection exists...');

            await vectorDbApi.ensureCollection(vectorDbConfig);
            const reachable = await vectorDbApi.ping(vectorDbConfig);
            if (!reachable) {
                throw new Error('Health check failed: /healthz returned a non-OK response.');
            }
            setVectorDbStatus(true);
            setTestStatus('✅ Collection is ready. Connection succeeded.');
        } catch (error) {
            setVectorDbStatus(false);
            setTestStatus(`❌ ${error instanceof Error ? error.message : String(error)}`);
        }
    };

    return (
        <div className="space-y-8">
            <header>
                <h1 className="text-4xl font-bold mb-2">Vector Database Integration</h1>
                <p className="text-gray-400 max-w-3xl">
                    Integrate an external vector database to offload storage and similarity search for large embedding corpora.
                    We recommend <span className="text-indigo-300 font-semibold">Qdrant</span>, an Apache 2.0 licensed, open-source vector database
                    that ships with HNSW indexing, quantization support, and a robust REST/gRPC API.
                </p>
            </header>

            <section className="bg-gray-800 border border-gray-700 rounded-lg p-6 space-y-6">
                <div className="flex items-center space-x-2">
                    <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold text-white ${vectorDbConfig.enabled ? (vectorDbStatus.reachable ? 'bg-green-500' : 'bg-red-500') : 'bg-gray-600'}`}>
                        {vectorDbConfig.enabled
                            ? (vectorDbStatus.reachable ? 'Qdrant Connected' : 'Qdrant Unreachable')
                            : 'Qdrant Disabled'}
                    </span>
                    {vectorDbStatus.lastChecked && vectorDbConfig.enabled && (
                        <span className="text-xs text-gray-400">
                            Checked {new Date(vectorDbStatus.lastChecked).toLocaleTimeString()}
                        </span>
                    )}
                </div>

                <div>
                    <h2 className="text-2xl font-semibold text-indigo-300 mb-2">Configuration</h2>
                    <p className="text-sm text-gray-400">These settings are stored locally and will be used when pushing/pulling embeddings from your vector DB.</p>
                </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="flex items-center space-x-3 md:col-span-2">
                            <input
                                type="checkbox"
                                id={fieldIds.enabled}
                                name="enabled"
                                checked={Boolean(vectorDbConfig.enabled)}
                                onChange={(e) => setVectorDbEnabled(e.target.checked)}
                                className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-600 rounded"
                            />
                            <label htmlFor={fieldIds.enabled} className="text-sm text-gray-300">Enable Qdrant integration (use for retrieval & persistence)</label>
                        </div>
                        <div>
                            <p className="text-sm font-semibold text-gray-300 mb-1">Provider</p>
                            <p className="text-sm text-gray-200">Qdrant (Apache 2.0)</p>
                            <p className="text-xs text-gray-500">Open-source, self-hostable, and cloud-ready.</p>
                        </div>

                    <div>
                        <label htmlFor={fieldIds.collection} className="block text-sm font-semibold text-gray-300 mb-1">Collection Name</label>
                        <input
                            type="text"
                            id={fieldIds.collection}
                            name="collectionName"
                            value={vectorDbConfig.collectionName}
                            onChange={handleChange}
                            className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            placeholder="auldlangsynth"
                        />
                    </div>

                    <div>
                        <label htmlFor={fieldIds.host} className="block text-sm font-semibold text-gray-300 mb-1">Host URL</label>
                        <input
                            type="text"
                            id={fieldIds.host}
                            name="host"
                            value={vectorDbConfig.host}
                            onChange={handleChange}
                            className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            placeholder="http://localhost:6333"
                        />
                        <p className="text-xs text-gray-500 mt-1">Local deployments default to port 6333 for REST.</p>
                    </div>

                    <div>
                        <label htmlFor={fieldIds.apiKey} className="block text-sm font-semibold text-gray-300 mb-1">API Key (optional)</label>
                        <input
                            type="password"
                            id={fieldIds.apiKey}
                            name="apiKey"
                            value={vectorDbConfig.apiKey}
                            onChange={handleChange}
                            className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            placeholder="Only required if Qdrant auth is enabled"
                        />
                    </div>

                    <div className="flex items-center space-x-3">
                        <input
                            type="checkbox"
                            id={fieldIds.useTls}
                            name="useTls"
                            checked={Boolean(vectorDbConfig.useTls)}
                            onChange={handleChange}
                            className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-600 rounded"
                        />
                        <label htmlFor={fieldIds.useTls} className="text-sm text-gray-300">Use TLS (HTTPS)</label>
                    </div>
                    <div>
                        <label htmlFor={fieldIds.vectorSize} className="block text-sm font-semibold text-gray-300 mb-1">Vector Size</label>
                        <input
                            type="number"
                            id={fieldIds.vectorSize}
                            name="vectorSize"
                            value={vectorDbConfig.vectorSize}
                            onChange={handleChange}
                            className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            min={1}
                        />
                        <p className="text-xs text-gray-500 mt-1">Must match the embedding dimension produced by your model.</p>
                    </div>
                    <div>
                        <label className="block text-sm font-semibold text-gray-300 mb-1">Distance Metric</label>
                        <div className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200">
                            Cosine
                        </div>
                    </div>
                </div>

                <div className="flex items-center space-x-3">
                    <button
                        onClick={handleTestConnection}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors"
                    >
                        Test Connection
                    </button>
                    {testStatus && <p className="text-sm text-gray-300">{testStatus}</p>}
                </div>
            </section>

            <section className="bg-gray-800 border border-gray-700 rounded-lg p-6 space-y-4">
                <h2 className="text-2xl font-semibold text-indigo-300">Why Qdrant?</h2>
                <ul className="list-disc list-inside text-gray-300 space-y-2 text-sm">
                    <li>Open-source (Apache 2.0) with active community and cloud offering.</li>
                    <li>Hybrid HNSW indexing with scalar/product quantization to keep vector storage lean.</li>
                    <li>Native filtering, payload metadata, and curl-friendly REST API for easy integration.</li>
                    <li>Works great with TypeScript/JavaScript via the official client or simple fetch calls.</li>
                </ul>
                <p className="text-sm text-gray-400">
                    Other open-source alternatives include <span className="font-semibold">Weaviate</span> (Business Source License),
                    <span className="font-semibold">Milvus</span> (Apache 2.0, CNCF), and <span className="font-semibold">Vespa</span> (Apache 2.0).
                    Qdrant strikes a balance between permissive licensing, self-hosting friendliness, and rich features.
                </p>
            </section>

            <section className="bg-gray-800 border border-gray-700 rounded-lg p-6 space-y-4">
                <h2 className="text-2xl font-semibold text-indigo-300">Next Steps</h2>
                <ol className="list-decimal list-inside text-sm text-gray-300 space-y-2">
                    <li>Deploy Qdrant (Docker: <code className="bg-gray-900 px-2 py-1 rounded">docker run -p 6333:6333 qdrant/qdrant</code>).</li>
                    <li>Use this panel to configure host/API key and optionally enable TLS.</li>
                    <li>Click “Test Connection” — the collection is created automatically if missing.</li>
                    <li>Toggle “Enable Qdrant integration” to route retrieval and persistence through Qdrant.</li>
                </ol>
            </section>
        </div>
    );
};

export { VectorDbIntegrationView };

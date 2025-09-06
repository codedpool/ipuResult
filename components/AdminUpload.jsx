'use client';
import React, { useState } from "react";

export default function AdminUpload() {
  const [pdfFile, setPdfFile] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [jsonOutput, setJsonOutput] = useState(null);
  const [error, setError] = useState(null);
  const [pushStats, setPushStats] = useState(null);

  async function handleUpload(e) {
    e.preventDefault();
    if (!pdfFile) {
      setError("Please select a PDF file.");
      return;
    }
    setParsing(true);
    setError(null);
    setJsonOutput(null);
    const formData = new FormData();
    formData.append("file", pdfFile);

    try {
      const res = await fetch("http://localhost:10000/parse", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("Failed to parse PDF");
      const data = await res.json();
      setJsonOutput(data);
    } catch (err) {
      setError(err.message || "Unknown error");
    } finally {
      setParsing(false);
    }
  }

  return (
    <div style={{padding:24}}>
      <h1>Admin – Upload Result PDF</h1>
      <form onSubmit={handleUpload} style={{marginBottom:24}}>
        <input 
          type="file" 
          accept=".pdf,application/pdf" 
          onChange={e => setPdfFile(e.target.files[0])} 
          required 
        />
        <button type="submit" disabled={parsing} style={{marginLeft:16}}>
          {parsing ? "Parsing..." : "Upload & Parse"}
        </button>
      </form>
      {error && <div style={{color:"red"}}>{error}</div>}
      {jsonOutput && (
        <div style={{marginTop:32}}>
          <h2>Parsed JSON Preview</h2>
            <pre style={{maxWidth:'90vw',maxHeight:'60vh',overflow:'auto', background:'#eee', padding:12, borderRadius:8, color:'#000'}}>
            {JSON.stringify(jsonOutput, null, 2)}
          </pre>
          <button 
            disabled={!jsonOutput}
            style={{margin:'16px 0'}}
            onClick={async () => {
              try {
                const res = await fetch('/api/push-to-db', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(jsonOutput)
                });
                const resp = await res.json();
                setPushStats(resp.stats || null);
                alert(resp.ok ? 'DB insert success!' : ('Failed: '+resp.error));
              } catch (err) {
                alert('Failed: '+(err.message||err));
              }
            }}>
            Push Parsed Result to Database
          </button>
          {pushStats && (
            <div style={{marginTop:12}}>
              <h3>Push Summary</h3>
              <pre style={{background:'#fafafa', padding:12, borderRadius:6, maxWidth:'90vw', overflow:'auto'}}>
                {JSON.stringify(pushStats, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

'use client';
import React, { useState } from "react";

export default function AdminUpload() {
  const [pdfFile, setPdfFile] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [jsonOutput, setJsonOutput] = useState(null);
  const [error, setError] = useState(null);
  const [pushStats, setPushStats] = useState(null);
  const [pushing, setPushing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [pushDone, setPushDone] = useState(false);

  async function handleUpload(e) {
    e.preventDefault();
    if (!pdfFile) {
      setError("Please select a PDF file.");
      return;
    }
    setParsing(true);
    setError(null);
    setJsonOutput(null);
    setPushStats(null);
    setPushDone(false);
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

  async function handlePushToDb() {
    setPushing(true);
    setPushStats(null);
    setPushDone(false);
    setProgress(0);
    // simulate progress/fake progress bar ticks, real feedback upon completion
    const interval = setInterval(() => {
      setProgress(prev => {
        if (prev >= 90) return prev; // Cap at 90% until done
        return prev + 5;
      });
    }, 400); // Update every 400ms

    try {
      const res = await fetch('/api/push-to-db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(jsonOutput)
      });
      const resp = await res.json();
      setProgress(100);
      setPushStats(resp.stats || { error: resp.error || "Unknown error" });
      setPushDone(true);
      if (resp.ok) {
        // Success message
        setTimeout(() => { alert('✅ Database push completed successfully!'); }, 250);
      } else {
        setTimeout(() => { alert('❌ Failed: ' + (resp.error || "Unknown error")); }, 250);
      }
    } catch (err) {
      setPushStats({ error: err.message || "Unknown error" });
      setTimeout(() => { alert('❌ Failed: ' + (err.message || "Unknown error")); }, 250);
    } finally {
      clearInterval(interval);
      setPushing(false);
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
            disabled={!jsonOutput || pushing}
            style={{margin:'16px 0'}}
            onClick={handlePushToDb}
          >
            {pushing ? "Pushing to Database..." : "Push Parsed Result to Database"}
          </button>
          {pushing && <p style={{marginTop:8}}>Processing and pushing data to database...</p>}
          <div style={{marginTop:8, width:'100%', background:'#eee', borderRadius:4, height:20}}>
            <div style={{width:`${progress}%`, background:'#4caf50', height:'100%', borderRadius:4, transition:'width 0.4s'}}></div>
            <p style={{textAlign:'center', margin:0, paddingTop:2, fontSize:13}}>{progress}%</p>
          </div>
          {pushStats && (
            <div style={{marginTop:18, border:'1px solid #d1d1d1', borderRadius:6, background:'#f9f9f9'}}>
              <h3 style={{margin:"8px 0 0 0",paddingLeft:12}}>Push Summary</h3>
              <pre style={{background:'#fafafa', color:'#0a0a0a', fontSize:15, padding:12,borderRadius:6, maxWidth:'90vw', overflow:'auto'}}>
                {JSON.stringify(pushStats, null, 2)}
              </pre>
              {pushStats.errors && pushStats.errors.length > 0 && (
                <div style={{color:'red',padding:"0 12px 10px"}}>
                  {pushStats.errors.slice(0,10).map((err,i)=>
                    <div key={i}>{err}</div>)}
                  {pushStats.errors.length > 10 && <div>...and {pushStats.errors.length - 10} more errors.</div>}
                </div>
              )}
              {pushDone && <div style={{color:'#0a6b00', background:'#e9ffe7', borderRadius:4, padding:"10px 20px", margin:"12px"}}>Completed!</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

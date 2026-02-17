'use client';
import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function AdminUpload() {
  const [pdfFile, setPdfFile] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [jsonOutput, setJsonOutput] = useState(null);
  const [error, setError] = useState(null);
  const [pushStats, setPushStats] = useState(null);
  const [pushing, setPushing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [pushDone, setPushDone] = useState(false);

  // Download Excel states
  const [batches, setBatches] = useState([]);
  const [selectedBatch, setSelectedBatch] = useState('');
  const [semesters, setSemesters] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [loadingSemesters, setLoadingSemesters] = useState(false);
  const [downloading, setDownloading] = useState(false);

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
      const res = await fetch("http://localhost:8000/parse", {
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

  // Fetch all batches on component mount
  useEffect(() => {
    async function fetchBatches() {
      setLoadingBatches(true);
      try {
        const res = await fetch('/api/batch-info');
        const data = await res.json();
        if (data.batches) {
          setBatches(data.batches);
        }
      } catch (err) {
        console.error('Error fetching batches:', err);
      } finally {
        setLoadingBatches(false);
      }
    }
    fetchBatches();
  }, []);

  // Fetch semesters when batch is selected
  useEffect(() => {
    if (!selectedBatch) {
      setSemesters([]);
      return;
    }
    async function fetchSemesters() {
      setLoadingSemesters(true);
      try {
        const res = await fetch(`/api/batch-info?batch=${encodeURIComponent(selectedBatch)}`);
        const data = await res.json();
        if (data.semesters) {
          setSemesters(data.semesters);
        }
      } catch (err) {
        console.error('Error fetching semesters:', err);
      } finally {
        setLoadingSemesters(false);
      }
    }
    fetchSemesters();
  }, [selectedBatch]);

  async function handleDownloadExcel(semester = null, downloadAll = false) {
    if (!selectedBatch) {
      alert('Please select a batch first');
      return;
    }

    setDownloading(true);
    try {
      const params = new URLSearchParams({
        batch: selectedBatch,
        downloadAll: downloadAll.toString()
      });
      
      if (!downloadAll && semester) {
        params.append('semester', semester);
      }

      const res = await fetch(`/api/download-excel?${params}`);
      
      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'Failed to download Excel');
      }

      // Create a blob from the response
      const blob = await res.blob();
      
      // Create a download link and trigger it
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadAll 
        ? `Results_Batch_${selectedBatch}_All_Semesters.xlsx`
        : `Results_Batch_${selectedBatch}_Semester_${semester}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      
      alert('✅ Excel file downloaded successfully!');
    } catch (err) {
      console.error('Error downloading Excel:', err);
      alert('❌ Failed to download Excel: ' + err.message);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="min-h-screen bg-white p-4 md:p-8">
      <div className="max-w-4xl mx-auto bg-white shadow-lg rounded-xl border border-gray-200 p-6 md:p-8">
        <h1 className="text-3xl font-bold text-center mb-6 text-black">Admin – Upload Result PDF</h1>
        <form onSubmit={handleUpload} className="mb-8 space-y-4">
          <div className="flex flex-col sm:flex-row gap-4 items-center">
            <Input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => setPdfFile(e.target.files[0])}
              required
              className="flex-1 border-gray-300 focus:border-black focus:ring-black"
            />
            <Button type="submit" disabled={parsing} className="bg-black text-white hover:bg-gray-800 px-6 py-2 rounded-lg transition-colors">
              {parsing ? "Parsing..." : "Upload & Parse"}
            </Button>
          </div>
        </form>
        {error && <p className="text-center text-red-500 mb-4">{error}</p>}
        {jsonOutput && (
          <div className="space-y-6">
            <div className="bg-gray-50 p-4 rounded-lg border">
              <h2 className="text-xl font-semibold mb-3 text-black">Parsed JSON Preview</h2>
              <pre className="bg-white border border-gray-200 rounded-lg p-4 text-sm overflow-auto max-h-96 text-black">
                {JSON.stringify(jsonOutput, null, 2)}
              </pre>
            </div>
            <div className="text-center">
              <Button
                disabled={!jsonOutput || pushing}
                onClick={handlePushToDb}
                className="bg-black text-white hover:bg-gray-800 px-6 py-2 rounded-lg transition-colors"
              >
                {pushing ? "Pushing to Database..." : "Push Parsed Result to Database"}
              </Button>
            </div>
            {pushing && <p className="text-center text-gray-600">Processing and pushing data to database...</p>}
            <div className="w-full bg-gray-200 rounded-full h-6 relative">
              <div
                className="bg-green-500 h-6 rounded-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              ></div>
              <p className="absolute inset-0 flex items-center justify-center text-sm font-medium text-black">
                {progress}%
              </p>
            </div>
            {pushStats && (
              <div className="bg-gray-50 p-4 rounded-lg border">
                <h3 className="text-lg font-semibold mb-3 text-black">Push Summary</h3>
                <pre className="bg-white border border-gray-200 rounded-lg p-4 text-sm overflow-auto max-h-64 text-black">
                  {JSON.stringify(pushStats, null, 2)}
                </pre>
                {pushStats.errors && pushStats.errors.length > 0 && (
                  <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg">
                    <h4 className="text-red-600 font-medium mb-2">Errors:</h4>
                    {pushStats.errors.slice(0, 10).map((err, i) => (
                      <div key={i} className="text-red-500 text-sm">{err}</div>
                    ))}
                    {pushStats.errors.length > 10 && (
                      <div className="text-red-500 text-sm">...and {pushStats.errors.length - 10} more errors.</div>
                    )}
                  </div>
                )}
                {pushDone && (
                  <div className="mt-4 p-3 bg-green-50 border border-green-200 rounded-lg">
                    <p className="text-green-600 font-medium">✅ Completed!</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Download Excel Section */}
      <div className="max-w-4xl mx-auto bg-white shadow-lg rounded-xl border border-gray-200 p-6 md:p-8 mt-8">
        <h1 className="text-3xl font-bold text-center mb-6 text-black">Download Results as Excel</h1>
        
        <div className="space-y-6">
          {/* Batch Selector */}
          <div className="space-y-2">
            <label className="block text-sm font-medium text-gray-700">Select Batch</label>
            <select
              value={selectedBatch}
              onChange={(e) => setSelectedBatch(e.target.value)}
              disabled={loadingBatches}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-black focus:border-transparent bg-white text-black"
            >
              <option value="">-- Select Batch --</option>
              {batches.map(batch => (
                <option key={batch} value={batch}>{batch}</option>
              ))}
            </select>
          </div>

          {/* Semester Buttons */}
          {selectedBatch && (
            <div className="space-y-4">
              {loadingSemesters ? (
                <p className="text-center text-gray-600">Loading semesters...</p>
              ) : semesters.length > 0 ? (
                <>
                  <div className="space-y-2">
                    <h3 className="text-lg font-semibold text-black">Download by Semester</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {semesters.map(semester => (
                        <Button
                          key={semester}
                          onClick={() => handleDownloadExcel(semester, false)}
                          disabled={downloading}
                          className="bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                        >
                          {semester}
                        </Button>
                      ))}
                    </div>
                  </div>
                  
                  <div className="border-t pt-4">
                    <Button
                      onClick={() => handleDownloadExcel(null, true)}
                      disabled={downloading}
                      className="w-full bg-green-600 text-white hover:bg-green-700 py-3 text-lg font-semibold transition-colors"
                    >
                      {downloading ? 'Downloading...' : 'Download All Semesters'}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-center text-gray-500">No results found for this batch</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

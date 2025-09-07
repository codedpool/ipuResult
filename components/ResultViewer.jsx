'use client';
import React, { useState } from "react";

export default function ResultViewer() {
  const [rollno, setRollno] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notfound, setNotfound] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setNotfound(false);
    setResult(null);
    const res = await fetch(`/api/result/${rollno}`);
    if (res.status === 404) {
      setNotfound(true);
      setLoading(false);
      return;
    }
    const data = await res.json();
    setResult(data.student);
    setLoading(false);
  }

  function groupBySemester(results) {
    const semesters = {};
    (results || []).forEach(r => {
      const sem = r.examSession?.semester || "N/A";
      if (!semesters[sem]) semesters[sem] = [];
      semesters[sem].push(r);
    });
    return semesters;
  }

  return (
  <div style={{padding:24, maxWidth:600, margin:'auto', color:'#000'}}>
      <h2>Student Result Viewer</h2>
      <form onSubmit={handleSubmit} style={{marginBottom:24}}>
        <input
          type="text"
          value={rollno}
          onChange={e => setRollno(e.target.value)}
          placeholder="Enter Enrollment/Roll Number"
          required
          style={{padding:8, fontSize:16, width:"60%", border:'1px solid #fff', color:'#fff', background:'transparent'}}
        />
        <button type="submit" style={{marginLeft:16, padding:8, fontSize:16, background:'#fff', color:'#000', border:'1px solid #fff'}}>Search</button>
      </form>
      {loading && <p>Loading...</p>}
      {notfound && <p style={{color:"red"}}>Student not found.</p>}
      {result &&
        <div style={{background:'#fafcff',padding:24, borderRadius:8}}>
          <h3 style={{marginTop:0}}>Name: {result.name}</h3>
          <p>
            Enrollment No: <b>{result.roll_number}</b><br/>
            SID: <b>{result.sid}</b><br/>
            College: <b>{result.college.name}</b><br/>
            Programme: <b>{result.programme.name}</b><br/>
            Batch: <b>{result.batch.year}</b>
          </p>

          {/* Semester-wise marks */}
          <h4>Results:</h4>
          {Object.entries(groupBySemester(result.studentResults)).map(([sem, marks]) => {
            const sgpaRecord = result.sgpaHistory.find(s => s.semester === sem);
            return (
              <div key={sem} style={{margin:'18px 0 14px'}}>
                <b>Semester: {sem}</b>
                <table style={{width:'100%',marginTop:8, color:'#000'}}>
                  <thead style={{background:'#e2eaea'}}>
                    <tr>
                      <th>Paper</th>
                      <th>Name</th>
                      <th>Credits</th>
                      <th>Exam</th>
                      <th>Internal</th>
                      <th>External</th>
                      <th>Total</th>
                      <th>Grade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {marks.map(res => (
                      <tr key={res.id}>
                        <td>{res.paper?.code}</td>
                        <td>{res.paper?.name || '-'}</td>
                        <td>{res.paper?.credits}</td>
                        <td>{res.examSession?.exam_name || '-'}</td>
                        <td>{res.internal_marks ?? '-'}</td>
                        <td>{res.external_marks ?? '-'}</td>
                        <td>{res.total_marks}</td>
                        <td>{res.grade}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {sgpaRecord && <p><b>SGPA: {sgpaRecord.sgpa}</b></p>}
              </div>
            );
          })}
          {result.cgpa && <h4>CGPA: {result.cgpa}</h4>}
        </div>
      }
    </div>
  );
}

'use client';
import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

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
    <div className="min-h-screen bg-white p-4 md:p-8">
      <div className="max-w-4xl mx-auto bg-white shadow-lg rounded-xl border border-gray-200 p-6 md:p-8">
        <h2 className="text-3xl font-bold text-center mb-6 text-black">Student Result Viewer</h2>
        <form onSubmit={handleSubmit} className="mb-8 flex flex-col sm:flex-row gap-4 items-center">
          <Input
            type="text"
            value={rollno}
            onChange={(e) => setRollno(e.target.value)}
            placeholder="Enter Enrollment/Roll Number"
            required
            className="flex-1 border-gray-300 focus:border-black focus:ring-black"
          />
          <Button type="submit" className="bg-black text-white hover:bg-gray-800 px-6 py-2 rounded-lg transition-colors">
            Search
          </Button>
        </form>
        {loading && <p className="text-center text-gray-600 mb-4">Loading...</p>}
        {notfound && <p className="text-center text-red-500 mb-4">Student not found.</p>}
        {result && (
          <div className="space-y-6">
            <div className="bg-gray-50 p-4 rounded-lg border">
              <h3 className="text-xl font-semibold mb-3 text-black">Student Details</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                <p><strong>Name:</strong> {result.name}</p>
                <p><strong>Enrollment No:</strong> {result.roll_number}</p>
                <p><strong>SID:</strong> {result.sid}</p>
                <p><strong>College:</strong> {result.college.name}</p>
                <p><strong>Programme:</strong> {result.programme.name}</p>
                <p><strong>Batch:</strong> {result.batch.year}</p>
              </div>
            </div>

            <div>
              <h4 className="text-2xl font-semibold mb-4 text-black">Results</h4>
              {Object.entries(groupBySemester(result.studentResults)).map(([sem, marks]) => {
                const sgpaRecord = result.sgpaHistory.find((s) => s.semester === sem);
                return (
                  <div key={sem} className="mb-8 bg-white border border-gray-200 rounded-lg p-2 md:p-4 shadow-sm overflow-x-auto">
                    <h5 className="text-lg font-medium mb-3 text-black">Semester {sem}</h5>
                    <Table className="min-w-full">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-center text-xs md:text-sm">Paper</TableHead>
                          <TableHead className="text-center text-xs md:text-sm">Name</TableHead>
                          <TableHead className="text-center text-xs md:text-sm">Credits</TableHead>
                          <TableHead className="text-center text-xs md:text-sm">Exam</TableHead>
                          <TableHead className="text-center text-xs md:text-sm">Internal</TableHead>
                          <TableHead className="text-center text-xs md:text-sm">External</TableHead>
                          <TableHead className="text-center text-xs md:text-sm">Total</TableHead>
                          <TableHead className="text-center text-xs md:text-sm">Grade</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {marks.map((res) => (
                          <TableRow key={res.id}>
                            <TableCell className="text-center text-xs md:text-sm">{res.paper?.code}</TableCell>
                            <TableCell className="text-center text-xs md:text-sm">{res.paper?.name || '-'}</TableCell>
                            <TableCell className="text-center text-xs md:text-sm">{res.paper?.credits}</TableCell>
                            <TableCell className="text-center text-xs md:text-sm">{res.examSession?.exam_name || '-'}</TableCell>
                            <TableCell className="text-center text-xs md:text-sm">{res.internal_marks ?? '-'}</TableCell>
                            <TableCell className="text-center text-xs md:text-sm">{res.external_marks ?? '-'}</TableCell>
                            <TableCell className="text-center text-xs md:text-sm">{res.total_marks}</TableCell>
                            <TableCell className="text-center text-xs md:text-sm">{res.grade}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {sgpaRecord && (
                      <div className="mt-4 text-center">
                        <span className="text-lg font-semibold text-black">SGPA: {sgpaRecord.sgpa}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {result.cgpa && (
              <div className="text-center bg-gray-100 p-4 rounded-lg border">
                <h4 className="text-2xl font-bold text-black">Overall CGPA: {result.cgpa}</h4>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

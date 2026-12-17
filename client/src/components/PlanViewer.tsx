import React, { useState, useEffect, useRef } from "react";
import { useParams } from "react-router-dom";
import { Loader2, AlertCircle, FileText, ZoomIn, ZoomOut, Maximize, CalendarCheck } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";

import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

// Load worker locally via Vite
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

// The app's discovery-call booking page (opens in a new tab so the brochure stays open)
const BOOK_CALL_URL = "/homeschool-application";

const PlanViewer = () => {
  const { id } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [leadData, setLeadData] = useState(null);
  const [numPages, setNumPages] = useState(null);
  
  const [containerWidth, setContainerWidth] = useState(window.innerWidth);
  const [zoom, setZoom] = useState(1);
  const pdfWrapperRef = useRef(null); 
  const scrollContainerRef = useRef(null);
  
  const [showNav, setShowNav] = useState(true);
  const [lastScrollY, setLastScrollY] = useState(0);

  // 🌟 CUSTOM SCROLLBAR STATES
  const [scrollHeight, setScrollHeight] = useState(0);
  const [clientHeight, setClientHeight] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartY = useRef(0);
  const dragStartScrollTop = useRef(0);

  useEffect(() => {
    const handleResize = () => setContainerWidth(window.innerWidth);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const fetchBrochureData = async () => {
      try {
        const response = await fetch(`https://api.curiousteamlearning.com/api/brochure-data/${id}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Failed to load brochure.");
        setLeadData(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchBrochureData();
  }, [id]);

  useEffect(() => {
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    if (viewportMeta) {
      viewportMeta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes');
    }
  }, []);

  useEffect(() => {
    const handleWheel = (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault(); 
        setZoom(prev => Math.min(Math.max(0.5, prev + (e.deltaY > 0 ? -0.1 : 0.1)), 4));
      }
    };
    document.addEventListener('wheel', handleWheel, { passive: false });
    return () => document.removeEventListener('wheel', handleWheel);
  }, []);

  // 🌟 CUSTOM SCROLLBAR LOGIC
  const updateScrollMetrics = () => {
    if (scrollContainerRef.current) {
      setScrollHeight(scrollContainerRef.current.scrollHeight);
      setClientHeight(scrollContainerRef.current.clientHeight);
      setScrollTop(scrollContainerRef.current.scrollTop);
    }
  };

  useEffect(() => {
    // Poll briefly after pages load to ensure we get the correct total height
    if (numPages) {
      const interval = setInterval(updateScrollMetrics, 500);
      setTimeout(() => clearInterval(interval), 3000);
      return () => clearInterval(interval);
    }
  }, [numPages, zoom]);

  const handleScroll = (e) => {
    updateScrollMetrics();
    const currentScrollY = e.target.scrollTop;
    if (currentScrollY > lastScrollY && currentScrollY > 60) {
      setShowNav(false);
    } else if (currentScrollY < lastScrollY) {
      setShowNav(true);
    }
    setLastScrollY(currentScrollY);
  };

  // Dragging functionality for the custom thumb
  const onThumbMouseDown = (e) => {
    e.preventDefault();
    setIsDragging(true);
    dragStartY.current = e.clientY;
    dragStartScrollTop.current = scrollContainerRef.current.scrollTop;
    document.body.style.userSelect = 'none'; // Prevent text highlighting while dragging
  };

  useEffect(() => {
    const onMouseMove = (e) => {
      if (!isDragging || !scrollContainerRef.current) return;
      const deltaY = e.clientY - dragStartY.current;
      
      const maxScrollTop = scrollHeight - clientHeight;
      const thumbHeight = Math.max((clientHeight / scrollHeight) * clientHeight, 40);
      const maxThumbTop = clientHeight - thumbHeight;
      
      // Calculate how much the actual container should scroll based on mouse movement
      const scrollMultiplier = maxScrollTop / maxThumbTop;
      scrollContainerRef.current.scrollTop = dragStartScrollTop.current + (deltaY * scrollMultiplier);
    };

    const onMouseUp = () => {
      setIsDragging(false);
      document.body.style.userSelect = '';
    };

    if (isDragging) {
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isDragging, scrollHeight, clientHeight]);

  const handleInternalLinkClick = ({ pageNumber }) => {
    const targetPage = document.getElementById(`pdf-page-${pageNumber}`);
    if (targetPage && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({
        top: targetPage.offsetTop - 100, 
        behavior: 'smooth'
      });
    }
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center bg-[#f7f4f1]">
        <Loader2 className="w-12 h-12 text-[#ed7f23] animate-spin mb-4" />
        <h2 className="text-[#1765a4] text-xl font-bold font-display">Unlocking your brochure...</h2>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center bg-[#f7f4f1] p-6 text-center">
        <AlertCircle className="w-16 h-16 text-red-500 mb-4" />
        <h2 className="text-2xl font-bold text-gray-800 mb-2">Oops! Link Invalid</h2>
        <p className="text-gray-600 mb-6">{error}</p>
        <a href="/" className="bg-[#1765a4] text-white px-6 py-3 rounded-full font-bold shadow-lg hover:-translate-y-1 transition-transform">
          Return to Homepage
        </a>
      </div>
    );
  }

  // Team preview links (from the "new brochure request" email) carry ?preview=1 and are not counted as the parent's view
  const isTeamPreview = new URLSearchParams(window.location.search).get("preview") === "1";
  const securePdfUrl = `https://api.curiousteamlearning.com/api/view-pdf/${id}${isTeamPreview ? "?preview=1" : ""}`;
  const basePdfWidth = Math.min(containerWidth * 0.95, 800);

  // Calculate Custom Scrollbar visual positions
  const showCustomScrollbar = scrollHeight > clientHeight;
  const thumbHeight = Math.max((clientHeight / scrollHeight) * clientHeight, 40);
  const maxScrollTop = scrollHeight - clientHeight;
  const maxThumbTop = clientHeight - thumbHeight;
  const thumbTop = maxScrollTop > 0 ? (scrollTop / maxScrollTop) * maxThumbTop : 0;

  return (
    <div 
      className="relative flex flex-col w-full h-screen bg-[#e2e8f0] overflow-hidden" 
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Completely hide native scrollbars so our custom one shines */}
      <style>
        {`
          .hide-native-scrollbar::-webkit-scrollbar {
            display: none !important;
          }
          .hide-native-scrollbar {
            -ms-overflow-style: none !important;
            scrollbar-width: none !important;
          }
        `}
      </style>

      {/* HEADER */}
      <div className={`absolute top-0 left-0 right-0 bg-white shadow-sm border-b border-gray-100 px-6 py-4 flex items-center justify-between z-40 transition-transform duration-300 ease-in-out ${showNav ? 'translate-y-0' : '-translate-y-full'}`}>
        <div className="flex items-center gap-3">
          <div className="bg-[#1765a4]/10 p-2 rounded-xl">
            <FileText className="w-6 h-6 text-[#1765a4]" />
          </div>
          <div>
            <h1 className="text-xl font-display font-bold text-[#1765a4] leading-tight">
              Cute Learning Complete Guide
            </h1>
            <p className="text-sm text-gray-500 font-medium hidden sm:block">
              Prepared exclusively for {leadData?.name}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden md:block text-xs font-bold text-gray-400 uppercase tracking-widest bg-gray-100 px-3 py-1 rounded-full">
            View Only
          </div>
          <a
            href={BOOK_CALL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 bg-[#ed7f23] text-white text-sm font-bold px-4 py-2 rounded-full shadow-md hover:bg-[#d96f17] transition-colors whitespace-nowrap"
          >
            <CalendarCheck className="w-4 h-4" />
            <span className="hidden sm:inline">Book a free call</span>
            <span className="sm:hidden">Book call</span>
          </a>
        </div>
      </div>

      {/* FLOATING ZOOM CONTROLS - Shifted left slightly to avoid custom scrollbar */}
      <div className={`fixed bottom-8 right-12 flex flex-col gap-3 z-50 transition-opacity duration-300 ${showNav ? 'opacity-100' : 'opacity-30 hover:opacity-100'}`}>
        <button onClick={() => setZoom(z => Math.min(z + 0.25, 4))} className="bg-white p-3 rounded-full shadow-xl text-[#1765a4] hover:bg-gray-50 transition-colors border border-gray-200">
          <ZoomIn className="w-5 h-5" />
        </button>
        <button onClick={() => setZoom(1)} className="bg-white p-3 rounded-full shadow-xl text-[#1765a4] hover:bg-gray-50 transition-colors border border-gray-200">
          <Maximize className="w-5 h-5" />
        </button>
        <button onClick={() => setZoom(z => Math.max(z - 0.25, 0.5))} className="bg-white p-3 rounded-full shadow-xl text-[#1765a4] hover:bg-gray-50 transition-colors border border-gray-200">
          <ZoomOut className="w-5 h-5" />
        </button>
      </div>

      {/* 🌟 CUSTOM SCROLLBAR TRACK & THUMB */}
      {showCustomScrollbar && (
        <div className="absolute top-0 right-0 bottom-0 w-3 md:w-4 bg-[#cbd5e1]/40 border-l border-[#cbd5e1] z-50">
          <div 
            onMouseDown={onThumbMouseDown}
            className={`absolute w-full rounded-full transition-colors duration-200 cursor-grab active:cursor-grabbing ${isDragging ? 'bg-[#ed7f23]' : 'bg-[#1765a4] hover:bg-[#1e78c2]'}`}
            style={{ 
              height: `${thumbHeight}px`, 
              top: `${thumbTop}px`,
              border: '2px solid transparent',
              backgroundClip: 'padding-box'
            }}
          />
        </div>
      )}

      {/* SCROLL CONTAINER */}
      <div 
        ref={scrollContainerRef}
        className="w-full h-full overflow-y-scroll hide-native-scrollbar pt-24 pb-32 px-4 md:px-8"
        onScroll={handleScroll}
      >
        <div className="w-fit min-w-full mx-auto">
          <div ref={pdfWrapperRef} className="flex flex-col items-center origin-center">

            <Document
              file={securePdfUrl}
              onLoadSuccess={({ numPages }) => {
                setNumPages(numPages);
                setTimeout(updateScrollMetrics, 100);
              }}
              onItemClick={handleInternalLinkClick}
              loading={<Loader2 className="w-10 h-10 text-[#1765a4] animate-spin mx-auto mt-10" />}
              error={<p className="text-red-500 mt-10 font-bold text-center">Failed to load the secure document.</p>}
              className="flex flex-col gap-8 pb-10" 
            >
              {Array.from(new Array(numPages), (el, index) => (
                <div 
                  key={`page_${index + 1}`} 
                  id={`pdf-page-${index + 1}`}
                  className="shadow-2xl rounded-sm bg-white overflow-hidden shrink-0 border border-gray-200 relative"
                >
                  <Page
                    pageNumber={index + 1}
                    width={basePdfWidth}
                    scale={zoom} 
                    renderTextLayer={false} 
                    renderAnnotationLayer={true} 
                    loading={<div className="h-96 flex items-center justify-center bg-gray-50"><Loader2 className="w-6 h-6 text-gray-400 animate-spin" /></div>}
                  />
                </div>               
              ))}
            </Document>
          </div>

          {/* END-OF-BROCHURE CALL TO ACTION (below the last page, outside the PDF) */}
          {numPages && (
            <div className="mx-auto mt-2 mb-56 md:mb-24 bg-white rounded-2xl shadow-lg border border-gray-200 p-6 md:p-8 text-center" style={{ maxWidth: basePdfWidth }}>
              <h2 className="text-xl md:text-2xl font-display font-bold text-[#1765a4] mb-2">
                Would you like to talk it through?
              </h2>
              <p className="text-gray-600 mb-5">
                Book a free 30-minute call with our counsellor. Tell us about your child, and we'll answer anything about the plan.
              </p>
              <a
                href={BOOK_CALL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 bg-[#ed7f23] text-white font-bold px-6 py-3 rounded-full shadow-lg hover:-translate-y-0.5 transition-transform"
              >
                <CalendarCheck className="w-5 h-5" /> Book a free discovery call
              </a>
            </div>
          )}
        </div>
      </div>

    </div>
  );
};

export default PlanViewer;
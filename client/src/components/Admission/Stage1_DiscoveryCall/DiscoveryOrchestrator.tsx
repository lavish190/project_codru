import React, { useState, useMemo, useEffect, useRef } from "react";
import { TextField, Button, Dialog, Autocomplete, Checkbox, FormControlLabel } from "@mui/material";
import { UserCheck, Calendar as CalendarIcon, Clock, Loader2, ArrowRight, Lock, Mail, Globe, ChevronLeft, ChevronRight, AlertTriangle } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import BookingConfirmed from "./BookingConfirmed";
import { AgreementTick, GoogleAgreement } from "../../Declarations";
import EmailCodeStep from "../../EmailCodeStep";
import GoogleIcon from "../../../assets/google.svg?url";
import { AdmissionData } from "../AdmissionPortal";
import { trackAdsConversion } from "../../../utils/googleAds";
import { trackMetaBooking, trackMetaPageView } from "../../../utils/metaPixel";
import { signOutAccount, startAccount } from "../../../utils/accounts";
import { isInAppBrowser } from "../../../utils/inAppBrowser";
import { forgetBooking, keepBooking, keptBooking } from "../../../utils/pendingBooking";

interface Props {
  admissionData: AdmissionData | null;
}

interface BookingDetails {
  parentName: string; email: string; phone: string; childAge: string | number; currentSchooling: string;
  slot: Date;
  whatsappOk: boolean;
}

// 🌍 Get Browser Timezones safely
const SUPPORTED_TIMEZONES = typeof (Intl as any).supportedValuesOf === "function" 
  ? (Intl as any).supportedValuesOf('timeZone') 
  : [Intl.DateTimeFormat().resolvedOptions().timeZone, 'Asia/Kolkata', 'America/New_York', 'Europe/London', 'Australia/Sydney'];

const formatTimeZone = (tz: string) => {
  try {
    const formatter = new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'shortOffset' });
    const offset = formatter.formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value || '';
    const city = tz.split('/').pop()?.replace(/_/g, ' ') || tz;
    return `${offset} - ${city}`;
  } catch { return tz; }
};

const getExtendedSearchTerms = (tz: string) => {
  const lower = tz.toLowerCase();
  const terms = [tz.replace(/_/g, " ")];
  if (lower.includes("kolkata") || lower.includes("calcutta")) terms.push("india", "bharat", "in");
  if (lower.includes("new_york") || lower.includes("chicago") || lower.includes("los_angeles")) terms.push("usa", "us", "united states", "america");
  if (lower.includes("london")) terms.push("uk", "united kingdom", "england", "great britain");
  if (lower.includes("dubai")) terms.push("uae", "united arab emirates", "middle east");
  if (lower.includes("sydney") || lower.includes("melbourne")) terms.push("australia", "au");
  if (lower.includes("toronto")) terms.push("canada", "ca");
  if (lower.includes("berlin")) terms.push("germany", "de");
  return terms.join(" ");
};

const TIMEZONE_OPTIONS = SUPPORTED_TIMEZONES.map(tz => ({
  value: tz,
  label: formatTimeZone(tz),
  searchString: `${tz.replace(/_/g, " ")} ${formatTimeZone(tz)} ${getExtendedSearchTerms(tz)}`.toLowerCase()
}));

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const DiscoveryOrchestrator: React.FC<Props> = ({ admissionData }) => {
  const [isConfirmed, setIsConfirmed] = useState(!!admissionData?.meetLink);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingSlots, setIsLoadingSlots] = useState(true);
  
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [showNewUserModal, setShowNewUserModal] = useState(false);
  
  // 🚨 NEW: Override Warning State
  const [showOverrideWarning, setShowOverrideWarning] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [agreed, setAgreed] = useState(false);

  const [selectedTimeZone, setSelectedTimeZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [viewDate, setViewDate] = useState(new Date());

  const slotsContainerRef = useRef<HTMLDivElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);

  const [availableUTCSlots, setAvailableUTCSlots] = useState<string[]>([]);

  useEffect(() => { trackMetaPageView(); }, []);

  // Offered only when the server can send it. Never ticked in advance: it is the parent's permission.
  const [whatsappOffered, setWhatsappOffered] = useState(false);
  const [whatsappOk, setWhatsappOk] = useState(false);
  useEffect(() => {
    fetch(`${import.meta.env.VITE_API}api/booking-options`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setWhatsappOffered(!!data?.whatsapp))
      .catch(() => {});
  }, []);

  const [formData, setFormData] = useState({
    parentName: admissionData?.name || "",
    email: admissionData?.email || "",
    phone: admissionData?.phone || "",
    childAge: admissionData?.childAge || "",
    currentSchooling: admissionData?.currentSchooling || "",
    selectedDate: "",
    selectedSlotObj: null as Date | null,
    meetLink: admissionData?.meetLink || "",
    meetingDateISO: admissionData?.meetingDateISO || ""
  });

  const handleInputChange = (e: any) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const keepForm = (step: "code" | "password" | "google") => {
    const { parentName, email, phone, childAge, currentSchooling, selectedDate, selectedSlotObj } = formData;
    if (!selectedSlotObj) return;
    keepBooking({ form: { parentName, email, phone, childAge, currentSchooling, selectedDate }, slot: selectedSlotObj.toISOString(), step, whatsappOk });
  };

  // Back on the page after a reload (phones do that when someone goes to read their mail) or
  // from Google: the form is filled in again and they carry on where they were.
  const returned = useRef(false);
  const provenEmail = useRef(""); // signed in with it on this page just now
  const [finishing, setFinishing] = useState(false);
  useEffect(() => {
    if (returned.current) return;
    returned.current = true;
    const kept = keptBooking();
    if (!kept) return;
    if (admissionData?.meetLink) return forgetBooking();
    const token = localStorage.getItem("jwtoken");
    const slot = new Date(kept.slot);
    // Google may have been another email than the one in the form: the account's email counts
    const form = { ...kept.form, email: (kept.step === "google" && admissionData?.email) || kept.form.email };
    setFormData(prev => ({ ...prev, ...form, selectedSlotObj: slot }));
    setViewDate(slot);
    setWhatsappOk(kept.whatsappOk);
    if (kept.step !== "google") {
      if (kept.step === "code") setShowOtpModal(true);
      else setShowNewUserModal(true);
    } else if (token && admissionData) {
      setFinishing(true);
      executeBooking(token, { ...form, slot, whatsappOk: kept.whatsappOk }).finally(() => setFinishing(false));
    } else {
      setShowOtpModal(true); // they came back without choosing a Google account
    }
  }, []);

  useEffect(() => {
    if (admissionData?.meetLink) {
      setIsConfirmed(true);
      setFormData(prev => ({
        ...prev,
        meetLink: admissionData.meetLink,
        meetingDateISO: admissionData.meetingDateISO
      }));
    }
  }, [admissionData]);

  useEffect(() => {
    const fetchDynamicSlots = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_API}api/available-slots`);
        if (res.ok) {
          const data = await res.json();
          setAvailableUTCSlots(data || []); 
        }
      } catch (error) {
        console.error("Failed to load availability", error);
      } finally {
        setIsLoadingSlots(false);
      }
    };
    fetchDynamicSlots();
  }, []);

  const validGlobalSlots = useMemo(() => {
    return availableUTCSlots.map(isoString => new Date(isoString));
  }, [availableUTCSlots]);

  const availableLocalDatesSet = useMemo(() => {
    const validDates = new Set<string>();
    validGlobalSlots.forEach(slotObj => {
      const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: selectedTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
      validDates.add(formatter.format(slotObj)); 
    });
    return validDates;
  }, [validGlobalSlots, selectedTimeZone]);

  const localSlotsForSelectedDate = useMemo(() => {
    if (!formData.selectedDate) return [];
    return validGlobalSlots.filter(dateObj => {
       const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: selectedTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
       return formatter.format(dateObj) === formData.selectedDate;
    });
  }, [formData.selectedDate, selectedTimeZone, validGlobalSlots]);

  useEffect(() => {
    if (formData.selectedDate && submitButtonRef.current) {
      setTimeout(() => {
        const rect = submitButtonRef.current?.getBoundingClientRect();
        if (rect) {
          const isFullyVisible = rect.bottom <= (window.innerHeight || document.documentElement.clientHeight);
          if (!isFullyVisible) {
            submitButtonRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        }
      }, 300); 
    }
  }, [formData.selectedDate]);

  const daysInMonth = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0).getDate();
  const firstDayOfMonth = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1).getDay();

  const handlePrevMonth = () => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1));
  const handleNextMonth = () => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1));

  const renderCalendarDays = () => {
    const days = [];
    const today = new Date();
    today.setHours(0,0,0,0);

    for (let i = 0; i < firstDayOfMonth; i++) {
      days.push(<div key={`empty-${i}`} className="w-8 h-8 md:w-10 md:h-10"></div>);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateObj = new Date(viewDate.getFullYear(), viewDate.getMonth(), d);
      const isPast = dateObj < today;
      
      const y = dateObj.getFullYear();
      const m = String(dateObj.getMonth() + 1).padStart(2, '0');
      const day = String(dateObj.getDate()).padStart(2, '0');
      const dateString = `${y}-${m}-${day}`;
      
      const isSelected = formData.selectedDate === dateString;
      const isDisabled = isPast || !availableLocalDatesSet.has(dateString);

      days.push(
        <button
          key={d}
          type="button"
          disabled={isDisabled}
          onClick={() => setFormData({ ...formData, selectedDate: dateString, selectedSlotObj: null })}
          className={`w-8 h-8 md:w-10 md:h-10 flex items-center justify-center rounded-full text-sm font-bold transition-all duration-200 ${
            isSelected ? "bg-[#1765a4] text-white shadow-md scale-110" :
            isDisabled ? "text-gray-300 cursor-not-allowed bg-gray-50/50" : 
            "text-gray-700 hover:bg-blue-50 hover:text-[#1765a4]"
          }`}
        >
          {d}
        </button>
      );
    }
    return days;
  };

  // 🚨 NEW: Intercepts the form submission to check for conflicting emails!
  const handleBookingSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!formData.selectedDate || !formData.selectedSlotObj) return alert("Select a date and time slot.");
    
    // Safety Net: Are they logged in, but trying to book with a NEW email?
    if (admissionData?.email && admissionData.email.toLowerCase() !== formData.email.toLowerCase().trim()) {
      setShowOverrideWarning(true);
      return; 
    }

    // Signed in with this email: it is proven already, so no code is needed
    const token = localStorage.getItem("jwtoken");
    if (token && (admissionData?.email || provenEmail.current === formData.email)) {
      executeBooking(token);
      return;
    }
    executeBookingFlow();
  };

  const sendCode = async (): Promise<string | void> => {
    try {
      const res = await fetch(`${import.meta.env.VITE_API}api/start-admission`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(formData)
      });
      if (!res.ok) return (await res.json().catch(() => ({}))).error || "We couldn't send the code. Please try again.";
    } catch { return "No internet. Please try again."; }
  };

  // 🚨 NEW: Moved the actual API logic into its own function so the modal can trigger it
  const executeBookingFlow = async () => {
    setIsSubmitting(true);
    const problem = await sendCode();
    setIsSubmitting(false);
    if (problem) return alert(problem);
    // Same step for everyone: prove the email first (AD18)
    keepForm("code");
    setShowOtpModal(true);
  };

  const executeBooking = async (token: string, details: BookingDetails = { ...formData, slot: formData.selectedSlotObj!, whatsappOk }) => {
    setIsSubmitting(true);
    provenEmail.current = details.email;
    forgetBooking();
    try {
      const startDateTime = details.slot;
      const res = await fetch(`${import.meta.env.VITE_API}api/confirm-discovery-call`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({
          title: `Discovery Call: ${details.parentName}`,
          date: startDateTime.toISOString(), 
          description: `Age: ${details.childAge}\nSchooling: ${details.currentSchooling}`,
          parentName: details.parentName,
          phone: details.phone,
          email: details.email,
          childAge: details.childAge,
          currentSchooling: details.currentSchooling,
          whatsappOk: details.whatsappOk
        })
      });
      const data = await res.json();
      if (res.ok) {
        trackAdsConversion("discoveryCall", { email: details.email, phone: details.phone });
        trackMetaBooking();
        setFormData(prev => ({ ...prev, meetLink: data.meetLink, meetingDateISO: startDateTime.toISOString() }));
        setShowOtpModal(false);
        setShowNewUserModal(false);
        setIsConfirmed(true);
      } else {
        // Signed in by now: the form is open again, and the next try needs no code
        setShowOtpModal(false);
        setShowNewUserModal(false);
        alert(data.error || "Failed to book slot. It may have just been taken!");
      }
    } catch (error) { alert("Booking error."); } 
    finally { setIsSubmitting(false); }
  };

  // Existing account -> logged in and booked. New email -> ask for a password next.
  const handleOtpEntered = async (code: string): Promise<string | void> => {
    try {
      const res = await fetch(`${import.meta.env.VITE_API}api/verify-admission-otp`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: formData.email, otp: code }),
      });
      const data = await res.json();
      if (!res.ok) return data.error || "That code isn't right.";
      if (data.token) {
        startAccount(data.token);
        await executeBooking(data.token);
      } else if (data.needsAccount) {
        keepForm("password");
        setShowOtpModal(false);
        setShowNewUserModal(true);
      }
    } catch { return "No internet. Please try again."; }
  };

  const changeEmail = () => {
    forgetBooking();
    setShowOtpModal(false);
    setShowNewUserModal(false);
    // after the dialog has closed and given the focus back
    setTimeout(() => document.querySelector<HTMLInputElement>('input[name="email"]')?.focus(), 400);
  };

  const continueWithGoogle = () => {
    keepForm("google");
    window.location.href = `${import.meta.env.VITE_API}auth/google?source=booking&returnTo=/homeschool-application`;
  };

  const handleNewUserSubmit = async () => {
    if (newPassword.length < 6) return alert("Please choose a password of at least 6 characters.");
    try {
      const regRes = await fetch(`${import.meta.env.VITE_API}register`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.parentName, email: formData.email, username: formData.email.split("@")[0] + Math.floor(Math.random() * 100),
          phone: formData.phone, password: newPassword, cpassword: newPassword, role: "Parent", declaration: agreed
        }),
      });
      const regData = await regRes.json();
      if (regRes.ok) {
        startAccount(regData.token);
        executeBooking(regData.token);
      } else alert(regData.error || "Registration failed.");
    } catch (error) { alert("Verification failed."); }
  };

  if (isConfirmed) {
    return <BookingConfirmed meetLink={formData.meetLink} meetingDate={formData.meetingDateISO} />;
  }

  return (
    <div className="max-w-[1200px] mx-auto relative">
      <form onSubmit={handleBookingSubmit} className="bg-white rounded-3xl shadow-xl border border-gray-100 overflow-hidden flex flex-col lg:flex-row">
        
        <div className="flex-1 p-8 md:p-12 lg:border-r border-gray-100 bg-white">
          <div className="flex items-center gap-4 mb-10">
            <div className="w-12 h-12 bg-blue-50 rounded-full flex items-center justify-center">
              <UserCheck className="w-6 h-6 text-[#1765a4]" />
            </div>
            <div>
              <h2 className="text-2xl font-display font-bold text-[#1765a4]">Family Details</h2>
              <p className="text-sm text-gray-500">Tell us about your child.</p>
            </div>
          </div>

          <div className="flex flex-col gap-6">
            <TextField label="Parent's Full Name" name="parentName" value={formData.parentName} onChange={handleInputChange} fullWidth required sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px' } }} />
            <div className="flex flex-col md:flex-row gap-6">
              <TextField label="Email Address" type="email" name="email" value={formData.email} onChange={handleInputChange} fullWidth required sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px' } }} />
              <TextField label="Phone Number" name="phone" value={formData.phone} onChange={handleInputChange} fullWidth required sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px' } }} />
            </div>
            {whatsappOffered && (
              <FormControlLabel
                control={<Checkbox checked={whatsappOk} onChange={(e) => setWhatsappOk(e.target.checked)} sx={{ py: 0, color: '#1765a4', '&.Mui-checked': { color: '#1765a4' } }} />}
                label={<span className="text-sm text-gray-600">Send my call details on WhatsApp too, from Curious Team Learning. <span className="text-gray-500">Outside India, start your number with + and the country code.</span></span>}
                sx={{ alignItems: 'flex-start', mt: '-12px', mr: 0 }}
              />
            )}
            <TextField label="Child's Age" type="number" name="childAge" value={formData.childAge} onChange={handleInputChange} fullWidth required sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px' } }} />
            <TextField label="Current Schooling Situation" name="currentSchooling" placeholder="e.g., Traditional School, Unschooling..." value={formData.currentSchooling} onChange={handleInputChange} fullWidth multiline rows={3} required sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px' } }} />
          </div>
        </div>

        <div className="flex-1 p-8 md:p-12 bg-[#fdf8f4]">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-2">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-orange-50 rounded-full flex items-center justify-center flex-shrink-0">
                <CalendarIcon className="w-6 h-6 text-[#ed7f23]" />
              </div>
              <h2 className="text-2xl font-display font-bold text-[#1765a4]">Schedule Call</h2>
            </div>
            
            <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-orange-100 shadow-sm w-full xl:w-64">
              <Globe size={16} className="text-[#ed7f23] flex-shrink-0" />
              <Autocomplete
                value={TIMEZONE_OPTIONS.find(opt => opt.value === selectedTimeZone) || TIMEZONE_OPTIONS[0]}
                onChange={(event, newValue) => {
                  if (newValue) {
                    setSelectedTimeZone(newValue.value);
                    setFormData({ ...formData, selectedSlotObj: null }); 
                  }
                }}
                options={TIMEZONE_OPTIONS}
                getOptionLabel={(option) => option.label}
                filterOptions={(options, { inputValue }) => {
                  const searchStr = inputValue.toLowerCase();
                  return options.filter(opt => opt.searchString.includes(searchStr));
                }}
                disableClearable
                renderInput={(params) => (
                  <TextField 
                    {...params} 
                    variant="standard"
                    placeholder="Search timezone..."
                    sx={{
                      '& .MuiInputBase-root': { fontSize: '0.75rem', fontWeight: 'bold', color: '#4b5563', textTransform: 'uppercase', padding: 0 },
                      '& .MuiInput-underline:before': { borderBottom: 'none !important' },
                      '& .MuiInput-underline:after': { borderBottom: 'none !important' },
                      '& .MuiInput-underline:hover:not(.Mui-disabled):before': { borderBottom: 'none !important' }
                    }}
                  />
                )}
                sx={{ flex: 1, '& .MuiAutocomplete-endAdornment': { top: 'calc(50% - 10px)' }, '& .MuiSvgIcon-root': { width: '0.8em', height: '0.8em' } }}
              />
            </div>
          </div>
          
          <div className="bg-transparent flex items-center justify-center text-sm text-gray-400 rounded-2xl pb-4 h-6">
            {isLoadingSlots ? "Loading counselor schedules..." : "Click a date to view available time slots."}
          </div>

          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-gray-800 text-lg">
                {viewDate.toLocaleString('default', { month: 'long', year: 'numeric' })}
              </h3>
              <div className="flex gap-2">
                <button type="button" onClick={handlePrevMonth} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors"><ChevronLeft size={20} /></button>
                <button type="button" onClick={handleNextMonth} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors"><ChevronRight size={20} /></button>
              </div>
            </div>
            
            <div className="grid grid-cols-7 gap-1 mb-2">
              {WEEKDAYS.map(day => <div key={day} className="text-center text-xs font-bold text-gray-400">{day}</div>)}
            </div>

            <div className="grid grid-cols-7 gap-1 place-items-center relative">
              {isLoadingSlots && (
                <div className="absolute inset-0 bg-white/70 backdrop-blur-sm z-10 flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-[#1765a4] animate-spin" />
                </div>
              )}
              {renderCalendarDays()}
            </div>
          </div>

          <div ref={slotsContainerRef}>
            <AnimatePresence mode="wait">
              {formData.selectedDate && (
                <motion.div
                  key="slots-container"
                  initial={{ height: 0, opacity: 0, overflow: "hidden" }}
                  animate={{ height: "auto", opacity: 1, overflow: "visible" }}
                  exit={{ height: 0, opacity: 0, overflow: "hidden" }}
                  transition={{ duration: 0.3, ease: "easeInOut" }}
                >
                  {localSlotsForSelectedDate.length > 0 ? (
                    <div className="mb-6">
                      <p className="text-sm font-bold text-gray-500 mb-3">Available time slots for {new Date(formData.selectedDate).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {localSlotsForSelectedDate.map((slotObj) => {
                          const timeString = slotObj.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: selectedTimeZone });
                          const isSelected = formData.selectedSlotObj?.getTime() === slotObj.getTime();
                          return (
                            <button
                              key={slotObj.getTime()} type="button" onClick={() => setFormData({ ...formData, selectedSlotObj: slotObj })}
                              className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border font-bold text-sm transition-all ${
                                isSelected ? 'bg-[#1765a4] text-white border-[#1765a4] shadow-md scale-[1.02]' : 'bg-white text-gray-600 border-gray-200 hover:border-[#1765a4]'
                              }`}
                            >
                              <Clock size={14} className={isSelected ? "text-white" : "text-gray-400"} />
                              {timeString}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white p-5 rounded-2xl border border-gray-100 text-center text-sm text-gray-500 mb-6">
                      <CalendarIcon className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                      No open slots available on this date.
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <Button 
            ref={submitButtonRef}
            type="submit" disabled={isSubmitting || !formData.selectedDate || !formData.selectedSlotObj} variant="contained" fullWidth
            endIcon={isSubmitting ? <Loader2 className="animate-spin" /> : <ArrowRight />} 
            sx={{ backgroundColor: '#ed7f23', borderRadius: '14px', padding: '14px', fontSize: '1.1rem', fontWeight: 'bold', textTransform: 'none', mt: formData.selectedDate ? 0 : 2 }}
          >
            {isSubmitting ? "Processing..." : "Confirm & Book Slot"}
          </Button>
        </div>
      </form>
      
      {/* 🚨 NEW: Account Override Warning Modal */}
      <AnimatePresence>
        {showOverrideWarning && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[999] flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 20 }} 
              animate={{ scale: 1, opacity: 1, y: 0 }} 
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl text-center"
            >
              <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={32} />
              </div>
              
              <h3 className="text-2xl font-display font-bold text-slate-800 mb-2">Wait a second!</h3>
              
              <p className="text-slate-600 text-sm mb-6 leading-relaxed">
                You are currently logged in as <strong className="text-slate-800">{admissionData?.email}</strong>. 
                If you proceed with <strong className="text-[#1765a4]">{formData.email}</strong>, you will be logged out of the current account. 
              </p>

              <div className="flex gap-3">
                <button 
                  onClick={() => setShowOverrideWarning(false)}
                  className="flex-1 py-3.5 rounded-xl font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => {
                    setShowOverrideWarning(false);
                    // 🚨 Safely flush the old account to prevent cross-contamination
                    signOutAccount();
                    executeBookingFlow(); 
                  }}
                  className="flex-1 py-3.5 rounded-xl font-bold text-white bg-red-500 hover:bg-red-600 shadow-lg shadow-red-500/20 transition active:scale-95"
                >
                  Log Out & Continue
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Both stay open when someone taps beside them: that used to lose the code */}
      <Dialog open={showOtpModal} slotProps={{ paper: { sx: { borderRadius: '24px', m: 2, width: '100%', maxWidth: 440 } } }}>
        <div className="px-5 py-7 sm:px-10 sm:py-9 text-center flex flex-col items-center">
          <Mail className="w-12 h-12 text-[#1765a4] mb-4" />
          <h3 className="text-2xl font-display font-bold text-[#1765a4] mb-2">Check Your Email</h3>
          <p className="text-gray-500 mb-6 text-sm">Enter the code sent to <b className="break-words">{formData.email}</b> to verify and book.</p>
          <EmailCodeStep email={formData.email} onCode={handleOtpEntered} onResend={sendCode} onChangeEmail={changeEmail} />
          {!isInAppBrowser() && (
            <div className="mt-5 w-full border-t border-gray-100 pt-5">
              <p className="mb-3 text-sm text-gray-500">Or book without a code:</p>
              <button type="button" onClick={continueWithGoogle} className="w-full flex items-center justify-center gap-3 bg-white border-2 border-gray-200 text-gray-700 py-3 rounded-xl font-bold hover:bg-gray-50 hover:border-gray-300 transition-all">
                <img src={GoogleIcon} alt="" className="w-5 h-5" /> Continue with Google
              </button>
              <GoogleAgreement />
            </div>
          )}
        </div>
      </Dialog>

      <Dialog open={showNewUserModal} slotProps={{ paper: { style: { borderRadius: '24px', padding: '10px' } } }}>
        <div className="p-8 text-center flex flex-col items-center w-full max-w-sm">
          <Lock className="w-12 h-12 text-[#ed7f23] mb-4" />
          <h3 className="text-2xl font-display font-bold text-[#1765a4] mb-2">Create Parent Account</h3>
          <p className="text-gray-500 mb-6 text-sm">Your email <b>{formData.email}</b> is verified. Set a password for your parent account.</p>
          <input type="password" placeholder="Create Password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
            className="w-full pl-4 py-3 mb-4 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#1765a4]" />
          <div className="mb-6 w-full"><AgreementTick checked={agreed} onChange={setAgreed} /></div>
          <Button onClick={handleNewUserSubmit} disabled={!agreed || isSubmitting} variant="contained" fullWidth sx={{ backgroundColor: '#ed7f23', borderRadius: '12px', padding: '12px', fontWeight: 'bold', textTransform: 'none' }}>
            {isSubmitting ? "Booking..." : "Create Account & Book Call"}
          </Button>
          <button type="button" onClick={changeEmail} disabled={isSubmitting} className="mt-4 text-sm font-bold text-gray-400 hover:text-gray-600">Use another email</button>
        </div>
      </Dialog>

      <Dialog open={finishing} slotProps={{ paper: { sx: { borderRadius: '24px' } } }}>
        <div role="status" className="p-8 flex items-center gap-3 font-bold text-[#1765a4]"><Loader2 className="animate-spin" /> Booking your call...</div>
      </Dialog>
    </div>
  );
};

export default DiscoveryOrchestrator;
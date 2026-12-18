export const DAYS_OF_WEEK = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const DEFAULT_EXAM_TYPES = ["MST-1", "MST-2", "FINAL EXAMINATION"];

export const ROLES = {
  ADMIN: "admin",
  TEACHER: "teacher",
  STUDENT: "student",
};

export function getRoleHomePath(role) {
  if (role === ROLES.ADMIN) return "/admin";
  if (role === ROLES.TEACHER) return "/teacher";
  return "/student";
}

export const ACCOUNT_STATUS = {
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
  SUSPENDED: "suspended",
};

/**
 * Returns local YYYY-MM-DD date string using the user's local timezone.
 */
export function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getTodayDayName(date = new Date()) {
  const names = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  return names[date.getDay()];
}

export function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDate(value) {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(value) {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function calcPercentage(obtained, total) {
  const o = Number(obtained);
  const t = Number(total);
  if (!Number.isFinite(o) || !Number.isFinite(t) || t <= 0) return 0;
  return Math.round((o / t) * 1000) / 10;
}

export function calcGrade(pct) {
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C";
  if (pct >= 40) return "D";
  return "F";
}

/**
 * Parse "HH:MM" into minutes since midnight for reliable time comparisons.
 */
export function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== "string") return -1;
  const [h, m] = timeStr.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

/**
 * Check whether a teacher user document is assigned to a given class/section.
 * Supports both multi-section assignments (`assignedSections` array) and
 * legacy single scalar fields (`assignedSemester`, `assignedSection`).
 */
export function teacherMatchesClass(teacherDoc, { department, semester, section, sectionId }) {
  if (!teacherDoc || teacherDoc.role !== ROLES.TEACHER) return false;

  if (Array.isArray(teacherDoc.assignedSections) && teacherDoc.assignedSections.length > 0) {
    const matched = teacherDoc.assignedSections.some((item) => {
      if (sectionId && item.sectionId && item.sectionId === sectionId) return true;
      return (
        (!department || item.department === department) &&
        (!semester || String(item.semester) === String(semester)) &&
        (!section || item.section === section)
      );
    });
    if (matched) return true;
  }

  return (
    (!department || teacherDoc.department === department) &&
    (!semester || String(teacherDoc.assignedSemester) === String(semester)) &&
    (!section || teacherDoc.assignedSection === section)
  );
}

/**
 * Safely check if an assignment deadline has passed.
 */
export function isDeadlinePassed(deadlineValue) {
  const d = toDate(deadlineValue);
  if (!d) return false;
  return Date.now() > d.getTime();
}

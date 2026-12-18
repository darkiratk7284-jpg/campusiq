import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";

function requireDb() {
  if (!db) {
    throw new Error("Firebase Firestore is not initialized. Check your .env configuration.");
  }
  return db;
}

/**
 * Generic collection fetch with optional where clauses and sorting.
 * Sorts client-side when composite indexes are not yet provisioned.
 */
export async function fetchCollection(collectionName, filters = [], sortFn = null) {
  const database = requireDb();
  const colRef = collection(database, collectionName);
  const constraints = filters
    .filter((f) => f && f.value !== undefined && f.value !== null && f.value !== "")
    .map((f) => where(f.field, f.op || "==", f.value));

  const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
  const snapshot = await getDocs(q);
  const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  return typeof sortFn === "function" ? items.sort(sortFn) : items;
}

/**
 * Generic real-time listener for a collection.
 */
export function subscribeCollection(collectionName, filters = [], onData, onError, sortFn = null) {
  const database = requireDb();
  const colRef = collection(database, collectionName);
  const constraints = filters
    .filter((f) => f && f.value !== undefined && f.value !== null && f.value !== "")
    .map((f) => where(f.field, f.op || "==", f.value));

  const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(typeof sortFn === "function" ? items.sort(sortFn) : items);
    },
    (err) => {
      if (typeof onError === "function") onError(err);
    }
  );
}

export async function createRecord(collectionName, data, actor = null) {
  const database = requireDb();
  const payload = {
    ...data,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...(actor
      ? {
          createdBy: actor.uid,
          createdByName: actor.fullName || actor.name || actor.email || "",
        }
      : {}),
  };
  const ref = await addDoc(collection(database, collectionName), payload);
  return ref.id;
}

export async function setRecord(collectionName, docId, data, actor = null, merge = true) {
  const database = requireDb();
  const payload = {
    ...data,
    updatedAt: serverTimestamp(),
    ...(actor
      ? {
          updatedBy: actor.uid,
          updatedByName: actor.fullName || actor.name || actor.email || "",
        }
      : {}),
  };
  await setDoc(doc(database, collectionName, docId), payload, { merge });
  return docId;
}

export async function updateRecord(collectionName, docId, data, actor = null) {
  const database = requireDb();
  const payload = {
    ...data,
    updatedAt: serverTimestamp(),
    ...(actor
      ? {
          updatedBy: actor.uid,
          updatedByName: actor.fullName || actor.name || actor.email || "",
        }
      : {}),
  };
  await updateDoc(doc(database, collectionName, docId), payload);
}

export async function deleteRecord(collectionName, docId) {
  const database = requireDb();
  await deleteDoc(doc(database, collectionName, docId));
}

export async function getRecord(collectionName, docId) {
  const database = requireDb();
  const snap = await getDoc(doc(database, collectionName, docId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/**
 * Record an audit log entry for important admin/teacher actions.
 */
export async function logActivity({ action, category, targetId = "", summary, actor }) {
  if (!db || !actor?.uid) return;
  try {
    await addDoc(collection(db, "activityLogs"), {
      action,
      category,
      targetId,
      summary,
      actorId: actor.uid,
      actorName: actor.fullName || actor.name || actor.email || "User",
      actorRole: actor.role || "",
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit logging
  }
}

export async function fetchRecentActivities(maxItems = 15) {
  const database = requireDb();
  const q = query(
    collection(database, "activityLogs"),
    orderBy("createdAt", "desc"),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Create an in-app notification for a target user or section.
 */
export async function createNotification(payload) {
  if (!db) return;
  await addDoc(collection(db, "notifications"), {
    ...payload,
    readBy: [],
    createdAt: serverTimestamp(),
  });
}

/**
 * Save a complete attendance session and its student attendance records atomically.
 * Uses deterministic IDs (`${date}__${sectionId}__${subjectId}`) to prevent duplicates.
 */
export async function saveAttendanceBatch({
  sessionId,
  sessionData,
  records,
  actor,
}) {
  const database = requireDb();
  const batch = writeBatch(database);

  const sessionRef = doc(database, "attendanceSessions", sessionId);
  batch.set(
    sessionRef,
    {
      ...sessionData,
      markedBy: actor.uid,
      markedByName: actor.fullName || actor.name || "",
      updatedAt: serverTimestamp(),
      createdAt: sessionData.createdAt || serverTimestamp(),
    },
    { merge: true }
  );

  for (const rec of records) {
    const recordId = `${sessionId}__${rec.studentId}`;
    const recRef = doc(database, "attendance", recordId);
    batch.set(
      recRef,
      {
        sessionId,
        studentId: rec.studentId,
        studentName: rec.studentName || "",
        rollNumber: rec.rollNumber || "",
        department: sessionData.department,
        course: sessionData.course || "",
        semester: sessionData.semester,
        section: sessionData.section,
        sectionId: sessionData.sectionId || "",
        subjectId: sessionData.subjectId,
        subjectName: sessionData.subjectName || "",
        teacherId: actor.uid,
        date: sessionData.date,
        status: rec.status,
        updatedAt: serverTimestamp(),
        createdAt: rec.createdAt || serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();
}

/**
 * Save student marks in bulk for an exam, using deterministic IDs to prevent duplicates.
 */
export async function saveMarksBatch({
  examKey,
  examMeta,
  entries,
  actor,
}) {
  const database = requireDb();
  const batch = writeBatch(database);

  for (const entry of entries) {
    const docId = `${examKey}__${entry.studentId}`;
    const ref = doc(database, "marks", docId);
    batch.set(
      ref,
      {
        ...examMeta,
        studentId: entry.studentId,
        studentName: entry.studentName || "",
        rollNumber: entry.rollNumber || "",
        obtainedMarks: Number(entry.obtainedMarks),
        maxMarks: Number(examMeta.maxMarks),
        percentage: Number(entry.percentage),
        remarks: entry.remarks || "",
        teacherId: examMeta.teacherId || actor.uid,
        updatedBy: actor.uid,
        updatedByName: actor.fullName || actor.name || "",
        updatedAt: serverTimestamp(),
        createdAt: entry.createdAt || serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();
}

/**
 * Synchronize a teacher's assignedSections array and primary scalar fields from sections collection.
 */
export async function syncTeacherAssignments(teacherId, sectionDocs, actor) {
  const database = requireDb();
  const assignedSections = sectionDocs.map((sec) => ({
    sectionId: sec.id,
    department: sec.department,
    course: sec.course || "",
    semester: sec.semester,
    section: sec.name,
  }));
  const primary = assignedSections[0] || {};
  await updateDoc(doc(database, "users", teacherId), {
    assignedSections,
    assignedSemester: primary.semester || "",
    assignedSection: primary.section || "",
    updatedBy: actor?.uid || "",
    updatedAt: serverTimestamp(),
  });
}

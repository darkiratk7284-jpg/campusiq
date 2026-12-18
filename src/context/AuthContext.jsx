import { useEffect, useState } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "../services/firebase";
import { ACCOUNT_STATUS, ROLES } from "../utils/academicUtils";
import { AuthContext } from "./useAuth";

export function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    if (!isFirebaseConfigured || !auth || !db) {
      return undefined;
    }

    let unsubscribeProfile = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      setFirebaseUser(user);

      if (!user) {
        setUserProfile(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      const userRef = doc(db, "users", user.uid);
      unsubscribeProfile = onSnapshot(
        userRef,
        (snap) => {
          if (snap.exists()) {
            setUserProfile({ id: snap.id, ...snap.data() });
          } else {
            setUserProfile(null);
          }
          setLoading(false);
        },
        (err) => {
          setAuthError(err.message || "Unable to load user profile.");
          setLoading(false);
        }
      );
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeProfile) unsubscribeProfile();
    };
  }, []);

  async function login(email, password, expectedRole = null) {
    if (!auth || !db) throw new Error("Firebase is not configured.");
    setAuthError("");
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    if (expectedRole) {
      const snap = await getDoc(doc(db, "users", cred.user.uid));
      const actualRole = snap.exists() ? snap.data()?.role : null;
      if (actualRole && actualRole !== expectedRole) {
        await signOut(auth);
        throw new Error(
          `Access restricted: this is the ${expectedRole.toUpperCase()} portal. Please use the ${actualRole.toUpperCase()} portal URL.`
        );
      }
    }
    return cred.user;
  }

  async function registerStudent(payload) {
    if (!auth || !db) throw new Error("Firebase is not configured.");
    const {
      fullName,
      email,
      password,
      rollNumber,
      department,
      course,
      semester,
      year,
      section,
      sectionId,
      assignedTeacherId,
      assignedTeacherName,
      phone,
    } = payload;

    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const uid = cred.user.uid;

    await setDoc(doc(db, "users", uid), {
      uid,
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.PENDING,
      rollNumber: rollNumber.trim(),
      department,
      course: course || "",
      semester: String(semester),
      year: String(year || ""),
      section,
      sectionId,
      assignedTeacherId: assignedTeacherId || "",
      assignedTeacherName: assignedTeacherName || "",
      phone: phone?.trim() || "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return cred.user;
  }

  async function registerTeacher(payload) {
    if (!auth || !db) throw new Error("Firebase is not configured.");
    const {
      fullName,
      email,
      password,
      employeeId,
      department,
      specialization,
      phone,
    } = payload;

    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const uid = cred.user.uid;

    await setDoc(doc(db, "users", uid), {
      uid,
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      role: ROLES.TEACHER,
      status: ACCOUNT_STATUS.PENDING,
      employeeId: employeeId.trim(),
      department,
      specialization: specialization?.trim() || "",
      phone: phone?.trim() || "",
      assignedSections: [],
      assignedSemester: "",
      assignedSection: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return cred.user;
  }

  async function refreshProfile() {
    if (!db || !firebaseUser) return null;
    const snap = await getDoc(doc(db, "users", firebaseUser.uid));
    const data = snap.exists() ? { id: snap.id, ...snap.data() } : null;
    setUserProfile(data);
    return data;
  }

  async function logout() {
    if (!auth) return;
    await signOut(auth);
    setUserProfile(null);
  }

  const value = {
    firebaseUser,
    userProfile,
    loading,
    authError,
    isFirebaseConfigured,
    isAuthenticated: Boolean(firebaseUser),
    isApproved: userProfile?.status === ACCOUNT_STATUS.APPROVED,
    role: userProfile?.role || null,
    login,
    registerStudent,
    registerTeacher,
    refreshProfile,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

import { assertFirebaseConfigured, firebaseConfigured } from "./firebase-config.mjs";
import {
  assertUniqueAliasName,
  assertUniqueGroupName,
  validateName
} from "./validation.mjs";

async function deterministicId(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createIdentifierDocumentId(value) {
  return deterministicId(value);
}

export function createAliasIdentifierLinkId(aliasId, identifierId) {
  return deterministicId(`${aliasId}\u0000${identifierId}`);
}

function validateIdentifierValue(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    const error = new Error("Вкажіть непорожній ID.");
    error.code = "data/invalid-identifier";
    throw error;
  }
  return value;
}

export function buildAuditEvent(firestore, user, event) {
  if (!user?.uid) {
    const error = new Error("Потрібна авторизація для запису змін.");
    error.code = "data/auth-required";
    throw error;
  }
  return {
    occurredAt: firestore.serverTimestamp(),
    actorUid: user.uid,
    actorEmail: user.email ?? "",
    entityType: event.entityType,
    entityId: event.entityId,
    actionType: event.actionType,
    previousValues: event.previousValues ?? {},
    newValues: event.newValues ?? {},
    relatedEntityIds: event.relatedEntityIds ?? {}
  };
}

const FIRESTORE_SDK_URL = "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// loadFirebase is injectable for tests; the app always uses ./firebase.js.
export function createDataAccess(isConfigured, loadFirestore, loadFirebase = () => import("./firebase.js")) {
  async function dependencies() {
    assertFirebaseConfigured(isConfigured);
    const [firestore, firebase] = await Promise.all([loadFirestore(), loadFirebase()]);
    assertFirebaseConfigured(isConfigured && firebase.db !== null);
    return { firestore, db: firebase.db, auth: firebase.auth };
  }

  function auditReference(firestore, db) {
    return firestore.doc(firestore.collection(db, "auditEvents"));
  }

  async function loadCollection(collectionName) {
    const { firestore, db } = await dependencies();
    const snapshot = await firestore.getDocs(firestore.collection(db, collectionName));
    return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
  }

  // Live updates of a collection. onNext receives the full list of documents on every change
  // (server timestamps are estimated until confirmed). Returns the onSnapshot unsubscribe function.
  async function subscribeToCollection(collectionName, onNext, onError) {
    const { firestore, db } = await dependencies();
    return firestore.onSnapshot(
      firestore.collection(db, collectionName),
      (snapshot) => onNext(snapshot.docs.map((document) => ({
        id: document.id, ...document.data({ serverTimestamps: "estimate" })
      }))),
      onError
    );
  }

  // Reads used by the operations below go through this instance, not the module-level exports.
  const loadGroups = () => loadCollection("groups");
  const loadAliases = () => loadCollection("aliases");

  // Optional source of live data (onSnapshot): (collectionName) => documents or null.
  // When set, validation reads before a write use it instead of reading the whole collection again.
  let liveCollections = null;
  function setLiveCollections(provider) {
    liveCollections = provider;
  }
  async function readForValidation(collectionName) {
    return liveCollections?.(collectionName) ?? loadCollection(collectionName);
  }

  async function createGroup(name) {
    const cleanName = validateName(name, "Підрозділ");
    const groups = await readForValidation("groups");
    assertUniqueGroupName(cleanName, groups);
    const { firestore, db, auth } = await dependencies();
    const groupRef = firestore.doc(firestore.collection(db, "groups"));
    const eventRef = auditReference(firestore, db);

    await firestore.runTransaction(db, async (transaction) => {
      const timestamp = firestore.serverTimestamp();
      transaction.set(groupRef, { name: cleanName, createdAt: timestamp, updatedAt: timestamp });
      transaction.set(eventRef, buildAuditEvent(firestore, auth.currentUser, {
        entityType: "group", entityId: groupRef.id, actionType: "created",
        newValues: { name: cleanName }
      }));
    });
    return { id: groupRef.id };
  }

  async function updateGroup(groupId, name) {
    const cleanName = validateName(name, "Підрозділ");
    const groups = await readForValidation("groups");
    if (!groups.some((group) => group.id === groupId)) {
      const error = new Error("Підрозділ не знайдено. Оновіть список і спробуйте ще раз.");
      error.code = "data/group-not-found";
      throw error;
    }
    assertUniqueGroupName(cleanName, groups, groupId);
    const { firestore, db, auth } = await dependencies();
    const groupRef = firestore.doc(db, "groups", groupId);
    const eventRef = auditReference(firestore, db);

    await firestore.runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(groupRef);
      if (!snapshot.exists()) throw missingRecordError("Підрозділ");
      const previousName = snapshot.data().name;
      transaction.update(groupRef, { name: cleanName, updatedAt: firestore.serverTimestamp() });
      transaction.set(eventRef, buildAuditEvent(firestore, auth.currentUser, {
        entityType: "group", entityId: groupId, actionType: "renamed",
        previousValues: { name: previousName }, newValues: { name: cleanName }
      }));
    });
  }

  async function createAlias(name, groupId) {
    const cleanName = validateName(name, "Псевдонім");
    const [groups, aliases] = await Promise.all([readForValidation("groups"), readForValidation("aliases")]);
    const group = groups.find((item) => item.id === groupId);
    if (!group) {
      const error = new Error("Перед створенням псевдоніма виберіть наявний підрозділ.");
      error.code = "data/group-not-found";
      throw error;
    }
    assertUniqueAliasName(cleanName, aliases, groupId);
    const { firestore, db, auth } = await dependencies();
    const aliasRef = firestore.doc(firestore.collection(db, "aliases"));
    const groupRef = firestore.doc(db, "groups", groupId);
    const eventRef = auditReference(firestore, db);

    await firestore.runTransaction(db, async (transaction) => {
      const groupSnapshot = await transaction.get(groupRef);
      if (!groupSnapshot.exists()) throw missingRecordError("Підрозділ");
      const timestamp = firestore.serverTimestamp();
      transaction.set(aliasRef, { name: cleanName, groupId, createdAt: timestamp, updatedAt: timestamp });
      transaction.set(eventRef, buildAuditEvent(firestore, auth.currentUser, {
        entityType: "alias", entityId: aliasRef.id, actionType: "created",
        newValues: { name: cleanName, groupId, groupName: groupSnapshot.data().name },
        relatedEntityIds: { groupId }
      }));
    });
    return { id: aliasRef.id };
  }

  async function updateAlias(aliasId, name, groupId) {
    const cleanName = validateName(name, "Псевдонім");
    const [groups, aliases] = await Promise.all([readForValidation("groups"), readForValidation("aliases")]);
    const group = groups.find((item) => item.id === groupId);
    if (!group) {
      const error = new Error("Перед збереженням виберіть наявний підрозділ.");
      error.code = "data/group-not-found";
      throw error;
    }
    if (!aliases.some((alias) => alias.id === aliasId)) throw missingRecordError("Псевдонім");
    assertUniqueAliasName(cleanName, aliases, groupId, aliasId);
    const { firestore, db, auth } = await dependencies();
    const aliasRef = firestore.doc(db, "aliases", aliasId);
    const groupRef = firestore.doc(db, "groups", groupId);
    const renameEventRef = auditReference(firestore, db);
    const moveEventRef = auditReference(firestore, db);
    let changed = false;

    await firestore.runTransaction(db, async (transaction) => {
      const [aliasSnapshot, groupSnapshot] = await Promise.all([
        transaction.get(aliasRef), transaction.get(groupRef)
      ]);
      if (!aliasSnapshot.exists()) throw missingRecordError("Псевдонім");
      if (!groupSnapshot.exists()) throw missingRecordError("Підрозділ");
      const previous = aliasSnapshot.data();
      const nameChanged = previous.name !== cleanName;
      const groupChanged = previous.groupId !== groupId;
      // Nothing changed: finish without writing the alias or an audit event.
      if (!nameChanged && !groupChanged) {
        changed = false;
        return;
      }
      const destinationName = groupSnapshot.data().name;
      transaction.update(aliasRef, { name: cleanName, groupId, updatedAt: firestore.serverTimestamp() });

      if (nameChanged) {
        transaction.set(renameEventRef, buildAuditEvent(firestore, auth.currentUser, {
          entityType: "alias", entityId: aliasId, actionType: "renamed",
          previousValues: { name: previous.name }, newValues: { name: cleanName },
          relatedEntityIds: { groupId }
        }));
      }
      if (groupChanged) {
        const sourceName = groups.find((item) => item.id === previous.groupId)?.name ?? "Невідомий підрозділ";
        transaction.set(moveEventRef, buildAuditEvent(firestore, auth.currentUser, {
          entityType: "alias", entityId: aliasId, actionType: "moved",
          previousValues: { groupId: previous.groupId, groupName: sourceName },
          newValues: { groupId, groupName: destinationName },
          relatedEntityIds: { fromGroupId: previous.groupId, toGroupId: groupId }
        }));
      }
      changed = true;
    });
    return { changed };
  }

  async function addIdentifierToAlias(aliasId, value) {
    const exactValue = validateIdentifierValue(value);
    const identifierId = await createIdentifierDocumentId(exactValue);
    const linkId = await createAliasIdentifierLinkId(aliasId, identifierId);
    const { firestore, db, auth } = await dependencies();
    const aliasRef = firestore.doc(db, "aliases", aliasId);
    const identifierRef = firestore.doc(db, "identifiers", identifierId);
    const linkRef = firestore.doc(db, "aliasIdentifierLinks", linkId);
    const identifierEventRef = auditReference(firestore, db);
    const linkEventRef = auditReference(firestore, db);

    await firestore.runTransaction(db, async (transaction) => {
      const [aliasSnapshot, identifierSnapshot, linkSnapshot] = await Promise.all([
        transaction.get(aliasRef), transaction.get(identifierRef), transaction.get(linkRef)
      ]);
      if (!aliasSnapshot.exists()) throw missingRecordError("Псевдонім");
      if (linkSnapshot.exists()) {
        const error = new Error("Цей ID уже пов’язано з вибраним псевдонімом.");
        error.code = "data/duplicate-link";
        throw error;
      }
      const alias = aliasSnapshot.data();
      const groupSnapshot = await transaction.get(firestore.doc(db, "groups", alias.groupId));
      if (!groupSnapshot.exists()) throw missingRecordError("Підрозділ");
      if (identifierSnapshot.exists() && identifierSnapshot.data().value !== exactValue) {
        const error = new Error("Виявлено конфлікт ID. Дані не змінено.");
        error.code = "data/identifier-id-collision";
        throw error;
      }

      const identifierData = identifierSnapshot.exists() ? identifierSnapshot.data() : null;
      const timestamp = firestore.serverTimestamp();
      if (!identifierData) {
        transaction.set(identifierRef, { value: exactValue, createdAt: timestamp, updatedAt: timestamp });
        transaction.set(identifierEventRef, buildAuditEvent(firestore, auth.currentUser, {
          entityType: "identifier", entityId: identifierId, actionType: "created",
          newValues: { value: exactValue }
        }));
      }
      transaction.set(linkRef, { aliasId, identifierId, createdAt: timestamp });
      transaction.set(linkEventRef, buildAuditEvent(firestore, auth.currentUser, {
        entityType: "aliasIdentifierLink", entityId: linkId, actionType: "added",
        newValues: { aliasId, identifierId, aliasName: alias.name, identifierValue: exactValue },
        relatedEntityIds: { aliasId, identifierId }
      }));
    });
    return { identifierId, linkId };
  }

  async function removeIdentifierFromAlias(linkId) {
    const { firestore, db, auth } = await dependencies();
    const linkRef = firestore.doc(db, "aliasIdentifierLinks", linkId);
    const eventRef = auditReference(firestore, db);
    await firestore.runTransaction(db, async (transaction) => {
      const linkSnapshot = await transaction.get(linkRef);
      if (!linkSnapshot.exists()) throw missingRecordError("Зв’язок");
      const link = linkSnapshot.data();
      const [aliasSnapshot, identifierSnapshot] = await Promise.all([
        transaction.get(firestore.doc(db, "aliases", link.aliasId)),
        transaction.get(firestore.doc(db, "identifiers", link.identifierId))
      ]);
      const aliasName = aliasSnapshot.exists() ? aliasSnapshot.data().name : "Невідомий псевдонім";
      const identifierValue = identifierSnapshot.exists() ? identifierSnapshot.data().value : "";
      transaction.delete(linkRef);
      transaction.set(eventRef, buildAuditEvent(firestore, auth.currentUser, {
        entityType: "aliasIdentifierLink", entityId: linkId, actionType: "removed",
        previousValues: { aliasId: link.aliasId, identifierId: link.identifierId, aliasName, identifierValue },
        relatedEntityIds: { aliasId: link.aliasId, identifierId: link.identifierId }
      }));
    });
  }

  function missingRecordError(label) {
    const error = new Error(`${label} не знайдено. Оновіть список і спробуйте ще раз.`);
    error.code = "data/record-not-found";
    return error;
  }

  return {
    loadGroups,
    loadAliases,
    loadIdentifiers: () => loadCollection("identifiers"),
    loadAliasIdentifierLinks: () => loadCollection("aliasIdentifierLinks"),
    loadAuditEvents: () => loadCollection("auditEvents"),
    subscribeToCollection,
    setLiveCollections,
    createGroup,
    updateGroup,
    createAlias,
    updateAlias,
    addIdentifierToAlias,
    removeIdentifierFromAlias
  };
}

const dataAccess = createDataAccess(firebaseConfigured, () => import(FIRESTORE_SDK_URL));

export const {
  loadGroups,
  loadAliases,
  loadIdentifiers,
  loadAliasIdentifierLinks,
  loadAuditEvents,
  subscribeToCollection,
  setLiveCollections,
  createGroup,
  updateGroup,
  createAlias,
  updateAlias,
  addIdentifierToAlias,
  removeIdentifierFromAlias
} = dataAccess;

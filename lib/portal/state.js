// Allowed state transitions (spec section 7). Anything else is rejected.
import { conflict } from "./errors.js";

export const TRANSITIONS = {
  booking: {
    pending_payment: ["confirmed", "cancelled"],
    confirmed: ["checked_in", "cancelled", "no_show"],
    checked_in: ["completed"],
    completed: [], cancelled: [], no_show: [],
  },
  episode: {
    recorded: ["editing"],
    editing: ["client_review"],
    client_review: ["revision_requested", "approved"],
    revision_requested: ["editing"],
    approved: ["delivered"],
    delivered: [],
  },
  invoice: {
    draft: ["issued"],
    issued: ["part_paid", "paid", "overdue", "void"],
    part_paid: ["paid", "overdue"],
    overdue: ["part_paid", "paid", "void"],
    paid: [], void: [],
  },
};

export const canTransition = (kind, from, to) => !!TRANSITIONS[kind]?.[from]?.includes(to);

export function assertTransition(kind, from, to) {
  if (!canTransition(kind, from, to)) throw conflict(`Cannot move ${kind} from ${from} to ${to}`);
}

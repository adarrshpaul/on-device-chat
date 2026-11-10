/**
 * Coreference Resolution Engine (Siri-Style Conversational Memory)
 *
 * Resolves anaphoric expressions and conversational pronouns across multi-turn dialogue:
 * - Pronouns: "it", "this", "that", "them", "the item"
 * - Ellipses & Continuation: "another one", "again", "one more", "once more", "add another"
 * - Relative Queries: "how much is it?", "what is its price?", "remove it", "tell me more about it"
 *
 * Inspects recent conversation history and prior agent actions/tool calls to recover
 * the true antecedent entity without requiring the user to repeat product or button names.
 *
 * Rule §7 (Architectural Honesty): If an antecedent cannot be resolved with high confidence,
 * leaves the query untouched rather than inventing an incorrect target entity.
 */

export interface CoreferenceResolution {
  resolvedQuery: string;
  originalQuery: string;
  antecedent?: string;
  antecedentType?: "product" | "button" | "section" | "action";
  modified: boolean;
}

export interface ConversationTurn {
  role: string;
  content: string;
}

export class CoreferenceResolver {
  // Common anaphoric triggers
  private static readonly PRONOUN_PATTERNS = [
    /\b(it|this|that|them|the item|the product|the thing)\b/i,
    /\b(another one|one more|once more|again|another)\b/i,
    /\b(remove it|delete it|take it out|clear it)\b/i,
    /\b(how much is it|what is its price|what's its price|what does it cost|how much does it cost)\b/i,
    /\b(tell me more about it|describe it|explain it|show me it)\b/i,
  ];

  /**
   * Check if a user query likely contains anaphoric references requiring resolution
   */
  static hasAnaphora(query: string): boolean {
    const q = query.trim();
    if (!q) return false;
    return this.PRONOUN_PATTERNS.some((pat) => pat.test(q));
  }

  /**
   * Resolve anaphoric references in userQuery using conversation history and working memory
   */
  static resolveAnaphora(
    userQuery: string,
    history: ConversationTurn[] = [],
    workingMemory?: Record<string, unknown>
  ): CoreferenceResolution {
    const trimmed = userQuery.trim();
    if (!this.hasAnaphora(trimmed) || history.length === 0) {
      return {
        resolvedQuery: trimmed,
        originalQuery: trimmed,
        modified: false,
      };
    }

    // 1. Recover candidate antecedent from workingMemory if available
    let antecedent: string | undefined;
    let antecedentType: "product" | "button" | "section" | "action" = "product";

    if (workingMemory) {
      if (typeof workingMemory.lastTargetName === "string" && workingMemory.lastTargetName) {
        antecedent = workingMemory.lastTargetName;
        antecedentType = "product";
      } else if (typeof workingMemory.lastInteractedElement === "string" && workingMemory.lastInteractedElement) {
        antecedent = workingMemory.lastInteractedElement;
        antecedentType = "button";
      }
    }

    // 2. If not found in working memory, extract from recent assistant/user dialogue turns (scanning backwards)
    if (!antecedent) {
      antecedent = this.extractAntecedentFromHistory(history);
    }

    if (!antecedent) {
      return {
        resolvedQuery: trimmed,
        originalQuery: trimmed,
        modified: false,
      };
    }

    // 3. Rewrite query contextually based on the intent pattern
    const lower = trimmed.toLowerCase();
    let resolved = trimmed;

    // Pattern A: "another one", "add another", "one more", "again"
    if (/\b(add\s+)?(another\s+one|one\s+more|once\s+more|another)\b/i.test(lower)) {
      resolved = `add ${antecedent} to cart`;
    } else if (/\b(remove\s+it|delete\s+it|take\s+it\s+out|clear\s+it)\b/i.test(lower)) {
      resolved = `remove ${antecedent} from cart`;
    } else if (/\b(how\s+much\s+is\s+it|what\s+is\s+its\s+price|what's\s+its\s+price|what\s+does\s+it\s+cost|how\s+much\s+does\s+it\s+cost)\b/i.test(lower)) {
      resolved = `what is the price of ${antecedent}`;
    } else if (/\b(tell\s+me\s+more\s+about\s+it|describe\s+it|explain\s+it)\b/i.test(lower)) {
      resolved = `describe ${antecedent}`;
    } else {
      // General pronoun substitution: replace standalone "it", "that", "this"
      resolved = trimmed.replace(/\b(it|that|this)\b/gi, antecedent);
    }

    return {
      resolvedQuery: resolved,
      originalQuery: trimmed,
      antecedent,
      antecedentType,
      modified: resolved.toLowerCase() !== trimmed.toLowerCase(),
    };
  }

  /**
   * Scan dialogue turns in reverse to identify the most salient discussed or interacted entity
   */
  private static extractAntecedentFromHistory(history: ConversationTurn[]): string | undefined {
    // Look at last 6 turns
    const recent = history.slice(-6).reverse();

    for (const turn of recent) {
      const text = turn.content || "";

      // 1. Look for explicit action confirmations (e.g. "Added Ultra ANC Headphones to cart", "Clicked Add Headphones")
      const actionMatch = text.match(/(?:added|clicked|selected|inspected|navigated to)\s+([A-Z0-9][A-Za-z0-9\s\-]+?)(?:\s+to\s+cart|\s+button|\.|\n|$)/i);
      if (actionMatch && actionMatch[1]) {
        const candidate = actionMatch[1].trim();
        if (candidate.length > 2 && !/^(the|a|an|button|card|item|page)$/i.test(candidate)) {
          return candidate;
        }
      }

      // 2. Look for bolded entity mentions (e.g. "**Ultra ANC Headphones**")
      const boldMatch = text.match(/\*\*([A-Za-z0-9\s\-]+?)\*\*/);
      if (boldMatch && boldMatch[1]) {
        const candidate = boldMatch[1].trim();
        if (candidate.length > 2 && !/^(step|step \d+|status|done|error|failed|human|note)$/i.test(candidate)) {
          return candidate;
        }
      }

      // 3. Look for product or target mentions in user requests (e.g. "Add headphones to cart")
      if (turn.role === "user") {
        const userMatch = text.match(/(?:add|buy|check|find|show|view)\s+([A-Za-z0-9\s\-]+?)(?:\s+to\s+cart|\s+please|\.|\n|$)/i);
        if (userMatch && userMatch[1]) {
          const candidate = userMatch[1].trim();
          if (candidate.length > 2 && !/^(it|that|this|something|anything|item)$/i.test(candidate)) {
            return candidate;
          }
        }
      }
    }

    return undefined;
  }
}

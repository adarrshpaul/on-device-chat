import React, { useState } from "react";
import {
  X,
  Minus,
  ArrowLeft,
  MoreHorizontal,
  Compass,
  History,
  Award,
  ShieldCheck,
  Zap,
  CircleDot,
  ArrowLeftRight,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  SquarePen,
  UserRound,
} from "lucide-react";
import { ModelTier, TierInfo } from "../lib/escalationManager";
import { openPermissionManager } from "../lib/permissions";
import { SmartChip } from "./SmartMode";

export type WidgetTab = "chat" | "navigator" | "history" | "evals" | "workflows" | "profiles";

interface ChatHeaderProps {
  currentTierInfo: TierInfo;
  activeTab: WidgetTab;
  recentTracesCount: number;
  sessionsCount?: number;
  canEscalate?: boolean;
  showTierMenu: boolean;
  isRecordingMacro?: boolean;
  dockPosition?: "left" | "right";
  isGhostMode?: boolean;
  isMobileExpanded?: boolean;
  onToggleTierMenu: () => void;
  onSelectTier: (tier: ModelTier) => void;
  onEscalate: () => void;
  onClose: () => void;
  /** Start a new conversation (shown when the current one has messages) */
  onNewChat?: () => void;
  onTabChange: (tab: WidgetTab) => void;
  onStartMacroRecording?: () => void;
  onStopMacroRecording?: () => void;
  onToggleDock?: () => void;
  onToggleCompact?: () => void;
  onToggleGhost?: () => void;
  onToggleMobileExpand?: () => void;
}

export const ChatHeader: React.FC<ChatHeaderProps> = ({
  currentTierInfo,
  activeTab,
  recentTracesCount,
  sessionsCount = 0,
  showTierMenu,
  isRecordingMacro = false,
  dockPosition = "right",
  isGhostMode = false,
  isMobileExpanded = false,
  onToggleTierMenu,
  onClose,
  onNewChat,
  onTabChange,
  onStartMacroRecording,
  onStopMacroRecording,
  onToggleDock,
  onToggleCompact,
  onToggleGhost,
  onToggleMobileExpand,
}) => {
  const [showOverflowMenu, setShowOverflowMenu] = useState(false);

  // When inside a secondary view (Nav Hub, History, Judge, Workflows), show a dedicated clean back bar
  if (activeTab !== "chat") {
    const titles: Record<WidgetTab, string> = {
      chat: "Chat",
      navigator: "AI Navigation Hub",
      history: "Session History",
      evals: "Judge & Evals Studio",
      workflows: "Workflows & Automations",
      profiles: "Profiles & memory",
    };

    return (
      <div className="bg-[var(--g4-bg-panel)] px-4 h-[52px] min-h-[48px] pt-[max(0.625rem,env(safe-area-inset-top))] border-b border-[var(--g4-border)] flex items-center justify-between select-none touch-none shrink-0 flex-nowrap">
        <button
          onClick={() => onTabChange("chat")}
          className="flex items-center gap-1.5 text-xs text-gray-300 hover:text-white font-medium min-h-[40px] px-2 rounded-[6px] hover:bg-white/5 transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft size={14} className="text-gray-400" />
          <span>Back to Chat</span>
        </button>

        <span className="text-xs font-semibold text-white tracking-tight truncate px-2">
          {titles[activeTab]}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          {onToggleCompact && (
            <button
              onClick={onToggleCompact}
              className="text-gray-400 hover:text-white w-[36px] h-[36px] rounded-[6px] hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
              title="Minimize to Picture-in-Picture Mini HUD"
              aria-label="Minimize"
            >
              <Minus size={14} />
            </button>
          )}
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white w-[36px] h-[36px] rounded-[6px] hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
            title="Close"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>
      </div>
    );
  }

  const iconBtn =
    "g4-header-btn w-7 h-7 rounded-[6px] flex items-center justify-center transition-colors cursor-pointer shrink-0";
  const menuItem =
    "w-full text-left px-2.5 py-1.5 rounded-[6px] text-gray-200 hover:text-white hover:bg-white/5 flex items-center justify-between cursor-pointer transition-colors";

  return (
    <div className="bg-[var(--g4-bg-panel)] px-3 h-[52px] min-h-[48px] pt-[max(0.625rem,env(safe-area-inset-top))] border-b border-[var(--g4-border)] flex items-center justify-between relative select-none touch-none shrink-0 flex-nowrap gap-2">
      {/* Left: Brand Identity + Distinct Model Selector Pill */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div
          className="flex items-center gap-1.5 min-w-0 cursor-help shrink-0"
          title={`EdgeOperator · 100% on-device · ${currentTierInfo.size}`}
        >
          <span className="relative w-6 h-6 rounded-md bg-[var(--g4-primary)] flex items-center justify-center shrink-0">
            <Zap size={13} className="text-white fill-white" />
            <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#0d121f]" />
          </span>
          <span className="font-semibold text-white text-[13px] tracking-tight whitespace-nowrap hidden sm:inline">
            EdgeOperator
          </span>
        </div>

        <SmartChip />
      </div>

      {/* Right: Workflows USP Button + Overflow Menu + Window Controls */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={() => onTabChange("workflows")}
          className="g4-header-workflows-btn h-7 px-2 text-[11px] font-semibold rounded-full cursor-pointer transition-all flex items-center gap-1 whitespace-nowrap active:scale-95 shadow-sm"
          title="Open Workflows & Automations Studio"
          aria-label="Open Workflows"
        >
          <Zap size={11} className="fill-amber-300 text-amber-300" />
          {!isRecordingMacro && <span className="hidden xs:inline">Workflows</span>}
        </button>

        {isRecordingMacro && (
          <button
            onClick={onStopMacroRecording}
            className="h-7 px-2 rounded-full flex items-center gap-1.5 bg-red-500/20 text-red-200 border border-red-500/40 text-[11px] font-semibold cursor-pointer hover:bg-red-500/30 transition-colors animate-pulse"
            title="Recording Macro... Click to Finish"
            aria-label="Finish macro recording"
          >
            <span className="w-2 h-2 rounded-full bg-red-500" />
            <span>REC</span>
          </button>
        )}

        {onNewChat && (
          <button onClick={onNewChat} className={iconBtn} title="New chat" aria-label="New chat">
            <SquarePen size={15} />
          </button>
        )}

        {/* Overflow Menu Button */}
        <div className="relative">
          <button
            onClick={() => {
              if (showTierMenu) onToggleTierMenu();
              setShowOverflowMenu(!showOverflowMenu);
            }}
            className={`${iconBtn} ${showOverflowMenu ? "bg-white/10 text-white" : ""}`}
            title="More views & settings"
            aria-label="More views and settings"
            aria-haspopup="menu"
            aria-expanded={showOverflowMenu}
          >
            <MoreHorizontal size={15} />
          </button>

          {/* Overflow Popover Menu */}
          {showOverflowMenu && (
            <div className="absolute right-0 top-9 w-56 bg-[#0c101d] border border-white/10 rounded-[8px] shadow-2xl p-1.5 z-50 animate-in fade-in zoom-in-95 duration-100 text-[12px]">
              <button
                onClick={() => {
                  setShowOverflowMenu(false);
                  onTabChange("profiles");
                }}
                className={menuItem}
              >
                <div className="flex items-center gap-2">
                  <UserRound size={13} className="text-emerald-300" />
                  <span>Profiles & memory</span>
                </div>
              </button>

              <button
                onClick={() => {
                  setShowOverflowMenu(false);
                  onTabChange("navigator");
                }}
                className={menuItem}
              >
                <div className="flex items-center gap-2">
                  <Compass size={13} className="text-emerald-400" />
                  <span>AI Navigation Hub</span>
                </div>
              </button>

              <button
                onClick={() => {
                  setShowOverflowMenu(false);
                  onTabChange("history");
                }}
                className={menuItem}
              >
                <div className="flex items-center gap-2">
                  <History size={13} className="text-cyan-400" />
                  <span>Session History</span>
                </div>
                {sessionsCount > 0 && (
                  <span className="text-[10px] text-gray-400 font-mono">
                    {sessionsCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => {
                  setShowOverflowMenu(false);
                  onTabChange("evals");
                }}
                className={menuItem}
              >
                <div className="flex items-center gap-2">
                  <Award size={13} className="text-purple-400" />
                  <span>Judge & Evals</span>
                </div>
                {recentTracesCount > 0 && (
                  <span className="text-[10px] text-purple-300 font-mono">
                    {recentTracesCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => {
                  setShowOverflowMenu(false);
                  if (isRecordingMacro) {
                    onStopMacroRecording?.();
                  } else {
                    onStartMacroRecording?.();
                  }
                }}
                className={menuItem}
              >
                <div className="flex items-center gap-2">
                  <CircleDot size={13} className={isRecordingMacro ? "text-red-400 animate-pulse" : "text-purple-400"} />
                  <span>{isRecordingMacro ? "Stop Recording Macro" : "Teach 1 → Batch N Macro"}</span>
                </div>
                <span className="text-[9px] font-mono px-1 rounded bg-purple-950/60 text-purple-300 border border-purple-500/30">
                  {isRecordingMacro ? "REC" : "Auto"}
                </span>
              </button>

              {/* Window Management Section (Moved from top header to eliminate horizontal clutter) */}
              {(onToggleDock || onToggleGhost) && (
                <>
                  <div className="my-1 border-t border-white/5" />
                  <div className="px-2.5 pt-1 pb-0.5 text-[9.5px] uppercase tracking-wider font-bold text-gray-500">
                    Window Controls
                  </div>
                  {onToggleDock && (
                    <button
                      onClick={() => {
                        setShowOverflowMenu(false);
                        onToggleDock();
                      }}
                      className={menuItem}
                    >
                      <div className="flex items-center gap-2">
                        <ArrowLeftRight size={13} className="text-gray-400" />
                        <span>{dockPosition === "left" ? "Dock to Right" : "Dock to Left"}</span>
                      </div>
                    </button>
                  )}
                  {onToggleGhost && (
                    <button
                      onClick={() => {
                        setShowOverflowMenu(false);
                        onToggleGhost();
                      }}
                      className={menuItem}
                    >
                      <div className="flex items-center gap-2">
                        {isGhostMode ? <EyeOff size={13} className="text-cyan-400" /> : <Eye size={13} className="text-gray-400" />}
                        <span>Ghost Mode (Transparent)</span>
                      </div>
                      <span className={`text-[9px] font-mono px-1 rounded border ${
                        isGhostMode ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40" : "text-gray-500 border-white/10"
                      }`}>
                        {isGhostMode ? "ON" : "OFF"}
                      </span>
                    </button>
                  )}
                </>
              )}

              <div className="my-1 border-t border-white/5" />
              <button
                onClick={() => {
                  setShowOverflowMenu(false);
                  openPermissionManager();
                }}
                className={menuItem}
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck size={13} className="text-[var(--eo-accent,#a5b4fc)]" />
                  <span>Permissions</span>
                </div>
              </button>
            </div>
          )}
        </div>

        {/* Mobile Expand / Collapse */}
        {onToggleMobileExpand && (
          <button
            onClick={onToggleMobileExpand}
            className={`${iconBtn} sm:hidden`}
            title={isMobileExpanded ? "Half Height (Show Game)" : "Expand Full Height"}
            aria-label="Toggle Height"
          >
            {isMobileExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        )}

        {/* Window Minimize */}
        {onToggleCompact && (
          <button
            onClick={onToggleCompact}
            className={iconBtn}
            title="Minimize to Picture-in-Picture Mini HUD"
            aria-label="Minimize"
          >
            <Minus size={13} />
          </button>
        )}

        {/* Window Close */}
        <button
          onClick={onClose}
          className={iconBtn}
          title="Close EdgeOperator"
          aria-label="Close EdgeOperator"
        >
          <X size={15} />
        </button>
      </div>

    </div>
  );
};

import { ApiKeyForm } from "./ApiKeysForm"
import { Button } from "@/components/ui/button"
import { useRef } from "react"
import { useSearchParams } from "react-router-dom"
import { ImportsForm } from "./ImportsForm"
import { UserSettingsForm } from "./UserSettingsForm"
import { TagsManagementForm } from "./TagsManagementForm"

export type Tab = "user" | "tags" | "apiKeys" | "imports" // Tabs in settings

const TABS: readonly [Tab, string][] = [
    ["user", "User"],
    ["tags", "Tags"],
    ["apiKeys", "API Keys"],
    ["imports", "Data Imports"],
]

const VALID_TABS = new Set<Tab>(TABS.map(([tab]) => tab))

function parseSettingsTab(value: string | null): Tab {
    if (value && VALID_TABS.has(value as Tab)) return value as Tab
    return "user"
}

export default function Settings() {
    const [searchParams, setSearchParams] = useSearchParams()
    const activeTab = parseSettingsTab(searchParams.get("tab"))
    const setActiveTab = (tab: Tab) => {
        setSearchParams(
            (prev) => {
                const next = new URLSearchParams(prev)
                next.set("tab", tab)
                return next
            },
            { replace: true }
        )
    }
    const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})

    const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
        let nextIndex: number | null = null
        if (e.key === "ArrowRight") {
            nextIndex = (index + 1) % TABS.length
        } else if (e.key === "ArrowLeft") {
            nextIndex = (index - 1 + TABS.length) % TABS.length
        } else if (e.key === "Home") {
            nextIndex = 0
        } else if (e.key === "End") {
            nextIndex = TABS.length - 1
        }
        if (nextIndex === null) return
        e.preventDefault()
        const [nextTab] = TABS[nextIndex]
        setActiveTab(nextTab)
        tabRefs.current[nextTab]?.focus()
    }

    return (
        <div className="flex flex-col h-full">
            {/* Header */}
            <div className="flex justify-between px-4 sm:px-6 pt-4 sm:pt-6 pb-4 items-center">
                <div>
                    <h1 className="font-display text-3xl sm:text-4xl font-semibold">Settings</h1>
                </div>
            </div>

            {/* Tab chips below header */}
            <div className="flex flex-wrap gap-2 px-4 sm:px-6 pb-2" role="tablist" aria-label="Settings sections">
                {TABS.map(([tab, label], index) => (
                    <Button
                        key={tab}
                        ref={(el) => { tabRefs.current[tab] = el }}
                        id={`settings-tab-${tab}`}
                        role="tab"
                        aria-selected={activeTab === tab}
                        aria-controls={`settings-panel-${tab}`}
                        tabIndex={activeTab === tab ? 0 : -1}
                        variant="outline"
                        className={`h-9 rounded-full px-4 font-normal ${
                            activeTab === tab
                                ? "border-border-strong bg-card text-foreground font-semibold shadow-paper"
                                : "border-border bg-transparent text-muted-foreground"
                        }`}
                        onClick={() => setActiveTab(tab)}
                        onKeyDown={(e) => handleTabKeyDown(e, index)}
                    >
                        {label}
                    </Button>
                ))}
            </div>

            {/* Main content */}
            <div
                id={`settings-panel-${activeTab}`}
                role="tabpanel"
                aria-labelledby={`settings-tab-${activeTab}`}
                className="flex-1 px-4 sm:px-6 py-4 overflow-y-auto overscroll-contain min-h-0"
            >
                {activeTab === "user" && <UserSettingsForm />}
                {activeTab === "tags" && <TagsManagementForm />}
                {activeTab === "apiKeys" && <ApiKeyForm />}
                {activeTab === "imports" && <ImportsForm onNavigateToApiKeys={() => setActiveTab("apiKeys")} />}
            </div>
        </div>
    )
}

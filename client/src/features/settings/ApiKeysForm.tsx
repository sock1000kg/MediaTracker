import { addApiKey, deleteApiKey, updateApiKey } from "@/api/apiKey"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { fetchApiKeysQueryOptions } from "@/queryOptions/fetchApiKeysQueryOptions"

import type { AllowedSource, ApiKey } from "@/types/mainTypes"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Eye, EyeOff } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { CLIENT_PROVIDERS, TMDB_LOGO_URL } from "@/lib/providers"
import { RAWG_URL, RAWG_ATTRIBUTION_TEXT } from "@/lib/gameFormat"

interface ServiceConfig {
    service: AllowedSource
    label: string
    /** Shown instead of the text label (e.g. TMDB's logo, which their attribution rules ask for) */
    labelLogo?: string
    placeholder?: string
    attribution?: React.ReactNode
}

const SERVICES: ServiceConfig[] = [
    {
        service: "tmdb",
        label: "TMDB",
        labelLogo: TMDB_LOGO_URL,
        placeholder: "TMDB API Key or read access token. Used for movie, TV, and Letterboxd search.",
        attribution: <span>{CLIENT_PROVIDERS.tmdb.attribution.text}</span>,
    },
    {
        service: "rawg",
        label: "RAWG",
        placeholder: "RAWG API Key. Used for game search.",
        attribution: (
            <a href={RAWG_URL} target="_blank" rel="noopener noreferrer" className="text-link underline-offset-4 hover:underline">
                {RAWG_ATTRIBUTION_TEXT}
            </a>
        ),
    },
    { service: "bgg", label: "BoardGameGeek", placeholder: "BoardGameGeek application token. Used for board game search." },
    { service: "steam", label: "Steam", placeholder: "Steam Web API Key. Used for Steam library import." },
]

function ApiKeyRow({
    config,
    hasKey,
    onSave,
    onDelete,
}: {
    config: ServiceConfig
    hasKey: boolean
    onSave: (service: AllowedSource, val: string, isUpdate: boolean) => Promise<boolean>
    onDelete: (service: AllowedSource) => Promise<boolean>
}) {
    const inputId = useId()
    const [input, setInput] = useState("")
    const [revealed, setRevealed] = useState(false)
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
    const [deleting, setDeleting] = useState(false)

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        const ok = await onSave(config.service, input, hasKey)
        if (ok) setInput("")
    }

    const handleConfirmDelete = async () => {
        setDeleting(true)
        try {
            const ok = await onDelete(config.service)
            if (ok) setInput("")
            setConfirmDeleteOpen(false)
        } finally {
            setDeleting(false)
        }
    }

    return (
        <form onSubmit={handleSubmit} className="rounded-xl border border-border bg-card p-4 shadow-paper">
            <div className="flex items-center gap-2 my-1">
                <label htmlFor={inputId} className="inline-flex items-center">
                    {config.labelLogo ? (
                        <img src={config.labelLogo} alt={config.label} className="block h-4 w-auto" />
                    ) : (
                        <span className="text-foreground font-medium">{config.label}</span>
                    )}
                </label>
                {hasKey && <span className="tag">Configured</span>}
            </div>
            <div className="flex gap-3 mt-2">
                <div className="relative flex-1">
                    <Input
                        id={inputId}
                        type={revealed ? "text" : "password"}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        className="pr-9"
                        placeholder={config.placeholder}
                    />
                    <button
                        type="button"
                        aria-label={revealed ? "Hide key" : "Show key"}
                        onClick={() => setRevealed((prev) => !prev)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm p-1"
                    >
                        {revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                </div>

                <Button type="submit" variant="amber" disabled={!input}>
                    {hasKey ? "Update" : "Add"}
                </Button>
                {hasKey && (
                    <Button
                        type="button"
                        variant="ghost"
                        className="text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={() => setConfirmDeleteOpen(true)}
                    >
                        Delete
                    </Button>
                )}
            </div>
            {config.attribution && (
                <span className="block text-muted-foreground text-xs mt-2">
                    {config.attribution}
                </span>
            )}

            <AlertDialog open={confirmDeleteOpen} onOpenChange={(open) => { if (!deleting) setConfirmDeleteOpen(open) }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove {config.label} API key?</AlertDialogTitle>
                        <AlertDialogDescription>
                            You won&apos;t be able to view the saved key again. Searches powered by {config.label} will stop working until you add a new key.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                        <Button type="button" variant="destructive" disabled={deleting} onClick={handleConfirmDelete}>
                            {deleting ? "Removing…" : "Remove key"}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </form>
    )
}

type ServerFeedback = { kind: "success" | "error"; text: string }

// This form only allows updating the key
export function ApiKeyForm() {
    const [serverFeedback, setServerFeedback] = useState<ServerFeedback | null>(null)
    const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const queryClient = useQueryClient()

    useEffect(() => () => {
        if (clearTimerRef.current) clearTimeout(clearTimerRef.current)
    }, [])

    const clearFeedback = () => {
        if (clearTimerRef.current) {
            clearTimeout(clearTimerRef.current)
            clearTimerRef.current = null
        }
        setServerFeedback(null)
    }

    const showFeedback = (feedback: ServerFeedback) => {
        clearFeedback()
        setServerFeedback(feedback)
        if (feedback.kind === "success") {
            clearTimerRef.current = setTimeout(() => {
                setServerFeedback(null)
                clearTimerRef.current = null
            }, 3000)
        }
    }

    const { data: apiKeys = [], error, isPending } = useQuery(fetchApiKeysQueryOptions())

    //Mutations
    const createMutation = useMutation({
        mutationFn: (key: ApiKey) => addApiKey(key),
        onSuccess: () => {
            queryClient.invalidateQueries({queryKey: fetchApiKeysQueryOptions().queryKey})
        }
    })

    const updateMutation = useMutation({
        mutationFn: (key: ApiKey) => updateApiKey(key),
        onSuccess: () => {
            queryClient.invalidateQueries({queryKey: fetchApiKeysQueryOptions().queryKey})
        }
    })

    const deleteMutation = useMutation({
        mutationFn: (key: ApiKey) => deleteApiKey(key),
        onSuccess: () => {
            queryClient.invalidateQueries({queryKey: fetchApiKeysQueryOptions().queryKey})
        }
    })

    //Handlers
    const handleSave = async (service: AllowedSource, value: string, isUpdate: boolean): Promise<boolean> => {
        clearFeedback()
        const payload: ApiKey = { key: value, service }
        try {
            await (isUpdate ? updateMutation : createMutation).mutateAsync(payload)
            return true
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : "Something went wrong"
            showFeedback({ kind: "error", text: message })
            return false
        }
    }

    const handleDelete = async (service: AllowedSource): Promise<boolean> => {
        clearFeedback()
        try {
            const res = await deleteMutation.mutateAsync({ service, key: "" })
            showFeedback({ kind: "success", text: res.message })

            // Immediately remove the key from cache to update UI (it'll be stuck when server responds with empty array)
            queryClient.setQueryData<ApiKey[]>(
                fetchApiKeysQueryOptions().queryKey,
                (oldData) => oldData?.filter(k => k.service !== service) ?? []
            )

            return true
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : "Something went wrong"
            showFeedback({ kind: "error", text: message })
            return false
        }
    }

    return (
        <div className="space-y-4">
            {/* INFO TEXT */}
            <div>
                <p className="text-muted-foreground text-sm">
                    Please register and enter your own API keys for these services, otherwise your searches will not be available.
                </p>
                <p className="text-muted-foreground text-xs">
                    Your API keys will not be displayed again. Please store them somewhere safe before submitting.
                </p>
            </div>

            {/* LOADING */}
            {isPending && <p className="text-muted-foreground animate-pulse">Checking your API Keys...</p>}
            {/* Error message */}
            {error && (
                <p role="alert" className="mt-2 text-center text-sm text-destructive">
                    {error.message}
                </p>
            )}
            {serverFeedback && (
                <p
                    role={serverFeedback.kind === "error" ? "alert" : "status"}
                    className={`text-center text-sm ${
                        serverFeedback.kind === "error" ? "text-destructive" : "text-link"
                    }`}
                >
                    {serverFeedback.text}
                </p>
            )}

            {SERVICES.map((config) => (
                <ApiKeyRow
                    key={config.service}
                    config={config}
                    hasKey={apiKeys.some((k) => k.service === config.service)}
                    onSave={handleSave}
                    onDelete={handleDelete}
                />
            ))}
        </div>
    )
}

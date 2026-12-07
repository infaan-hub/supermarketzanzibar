"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import {
  fetchNotificationTestStatus,
  sendTestNotification,
} from "@/lib/api";

export default function AdminNotificationTestPage() {
  const toast = useToast();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchNotificationTestStatus()
      .then((res) => {
        if (!cancelled) setEnabled(res.enabled);
      })
      .catch(() => {
        if (!cancelled) setEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSend() {
    if (sending) return;
    setSending(true);
    setSentTo(null);
    try {
      const res = await sendTestNotification();
      setSentTo(res.recipients);
      toast.success(
        `Test notification sent to ${res.recipients} account(s)${typeof res.pushSent === "number" ? ` — ${res.pushSent} device push(es) delivered` : ""}.`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to send test notification.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-[860px] space-y-6">
      <PageHeader
        title="Notifications"
        description="Send a test device notification to every active account so you can verify the bell and bottom-sheet panel on all devices."
      />

      <Card>
        <CardHeader>
          <CardTitle>Test device notification</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {enabled === null ? (
            <p className="text-sm text-muted">Checking test status…</p>
          ) : enabled ? (
            <>
              <p className="text-sm text-muted">
                Test notifications are{" "}
                <strong className="text-foreground">enabled</strong> by the{" "}
                <code className="font-mono text-foreground">
                  NOTIFICATION_TEST_ENABLED
                </code>{" "}
                environment variable. Sending creates a bell notification for
                every active account — signed-in devices will see it in the
                notifications bottom sheet within about 30 seconds. When Web
                Push is configured (VAPID keys set), subscribed devices also
                receive an instant browser push notification.
              </p>
              <Button
                size="lg"
                onClick={() => void handleSend()}
                isLoading={sending}
              >
                Send test notification to all devices
              </Button>
              {sentTo !== null && (
                <p className="text-sm text-success">
                  Sent to {sentTo} active account(s).
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-muted">
                Test notifications are{" "}
                <strong className="text-foreground">disabled</strong>. Set{" "}
                <code className="font-mono text-foreground">
                  NOTIFICATION_TEST_ENABLED=true
                </code>{" "}
                in the server environment and restart the app to enable the
                test sender.
              </p>
              <Button size="lg" disabled>
                Send test notification to all devices
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

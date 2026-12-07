// Current user profile & password page (`/profile`).

"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useAuth } from "@/components/auth/auth-provider";
import { useToast } from "@/components/ui/toast";
import {
  deleteProfileImage,
  fetchMySupermarket,
  fetchPushStatus,
  unsubscribePushDevice,
  updateMe,
  uploadProfileImage,
} from "@/lib/api";
import {
  enableDeviceNotifications,
  getExistingDeviceSubscription,
  isIosDevice,
  isPushSupported,
  isStandaloneDisplay,
  unsubscribeDeviceFromPush,
} from "@/lib/push-client";
import type { PushStatusResponse, Supermarket } from "@/types/api";
import { normalizeRole, roleLabel } from "@/lib/auth/roles";
import {
  effectiveSubscriptionEnd,
  subscriptionStatus,
} from "@/lib/subscription";
import { formatBusinessDateTime } from "@/lib/format";

export default function ProfilePage() {
  const { user, refreshUser, logout } = useAuth();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [removingImage, setRemovingImage] = useState(false);
  const [imageBust, setImageBust] = useState<string>("");
  const [imgFailed, setImgFailed] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Device notifications (available to every signed-in role)
  const [pushStatus, setPushStatus] = useState<PushStatusResponse | null>(null);
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [devicePermission, setDevicePermission] = useState<
    NotificationPermission | undefined
  >(undefined);
  const [iosInstallNeeded, setIosInstallNeeded] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  // Assigned supermarket + its subscription window (store staff only)
  const [mySupermarket, setMySupermarket] = useState<Supermarket | null>(null);
  const [subscriptionLoaded, setSubscriptionLoaded] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetchMySupermarket()
      .then((value) => {
        if (!cancelled) setMySupermarket(value);
      })
      .finally(() => {
        if (!cancelled) setSubscriptionLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function refreshPushState() {
    try {
      const status = await fetchPushStatus();
      setPushStatus(status);
      const subscription = await getExistingDeviceSubscription().catch(
        () => null,
      );
      setDeviceSubscribed(Boolean(subscription));
      setDevicePermission(
        typeof Notification !== "undefined"
          ? Notification.permission
          : undefined,
      );
      setIosInstallNeeded(isIosDevice() && !isStandaloneDisplay());
    } catch {
      setPushStatus({ enabled: false, publicKey: null, subscribed: false });
    }
  }

  useEffect(() => {
    void refreshPushState();
  }, []);

  async function handleEnableNotifications() {
    if (pushBusy || !pushStatus?.publicKey) return;
    setPushBusy(true);
    try {
      const ok = await enableDeviceNotifications(pushStatus.publicKey);
      if (ok) {
        toast.success("Device notifications enabled on this device.");
      } else if (
        typeof Notification !== "undefined" &&
        Notification.permission === "denied"
      ) {
        toast.error(
          "Notifications are blocked in this browser's settings.",
        );
      }
      await refreshPushState();
    } catch {
      toast.error("Unable to enable device notifications.");
    } finally {
      setPushBusy(false);
    }
  }

  async function handleDisableNotifications() {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const endpoint = await unsubscribeDeviceFromPush();
      if (endpoint) {
        await unsubscribePushDevice(endpoint).catch(() => undefined);
      }
      toast.success("Device notifications disabled on this device.");
      await refreshPushState();
    } catch {
      toast.error("Unable to disable device notifications.");
    } finally {
      setPushBusy(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    setFullName(user.full_name);
    setEmail(user.email);
    setPhone(user.phone);
    setAddress(user.address);
    setImgFailed(false);
  }, [user]);

  const handleUploadPhoto = async (file: File) => {
    setUploadingImage(true);
    setProfileError(null);
    try {
      const res = await uploadProfileImage(file);
      setImageBust(res.updatedAt || String(Date.now()));
      setImgFailed(false);
      await refreshUser();
      toast.success("Profile image updated.");
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : "Unable to upload profile image.",
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRemovePhoto = async () => {
    setRemovingImage(true);
    setProfileError(null);
    try {
      await deleteProfileImage();
      setImageBust(String(Date.now()));
      await refreshUser();
      toast.success("Profile image removed.");
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : "Unable to remove profile image.",
      );
    } finally {
      setRemovingImage(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    try {
      await updateMe({
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        address: address.trim(),
      });
      await refreshUser();
      toast.success("Profile saved.");
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : "Unable to update profile.",
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    setSavingPassword(true);
    try {
      await updateMe({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated successfully.");
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : "Unable to change password.",
      );
    } finally {
      setSavingPassword(false);
    }
  };

  if (!user) return null;

  const initials = (user.full_name || user.username).slice(0, 2).toUpperCase();
  const userRole = normalizeRole(user.role);
  const isStoreStaff = userRole === "manager" || userRole === "marketmaster";
  const subscriptionWindow = {
    startAt: mySupermarket?.subscriptionStartAt
      ? new Date(mySupermarket.subscriptionStartAt)
      : null,
    endAt: mySupermarket?.subscriptionEndAt
      ? new Date(mySupermarket.subscriptionEndAt)
      : null,
    bonusDays: mySupermarket?.subscriptionBonusDays ?? 0,
  };
  const subStatus = subscriptionStatus(subscriptionWindow);
  const subEffectiveEnd = effectiveSubscriptionEnd(
    subscriptionWindow.endAt,
    subscriptionWindow.bonusDays,
  );
  const subDaysLeft = subEffectiveEnd
    ? Math.ceil((subEffectiveEnd.getTime() - Date.now()) / 86_400_000)
    : null;
  const subStatusLabel =
    subStatus === "active"
      ? "Active"
      : subStatus === "scheduled"
        ? "Not started"
        : subStatus === "ended"
          ? "Ended"
          : "Not set";
  const subBadgeVariant =
    subStatus === "active"
      ? "success"
      : subStatus === "scheduled"
        ? "warning"
        : subStatus === "ended"
          ? "danger"
          : "secondary";
  const hasPhoto = Boolean(user.profile_image_available || user.profile_image_url) && !imgFailed;
  const photoUrl = user.profile_image_url
    ? `${user.profile_image_url}${imageBust ? `&b=${encodeURIComponent(imageBust)}` : ""}`
    : `/api/auth/me/image?u=${encodeURIComponent(user.id)}&b=${encodeURIComponent(imageBust || "1")}`;

  return (
    <div className="mx-auto max-w-[1040px] space-y-2.5 sm:space-y-4 lg:space-y-6">
      <PageHeader
        title="My Profile"
        description={`@${user.username}${user.last_login ? ` · Last sign-in ${formatBusinessDateTime(user.last_login)}` : ""}`}
        actions={
          <>
            <Badge variant="default">{roleLabel(user.role)}</Badge>
            <Button size="sm" variant="secondary" className="h-7 px-2.5 text-[11px] sm:h-8" onClick={() => void logout()}>
              Sign out
            </Button>
          </>
        }
      />

      {/* Profile Image Card */}
      <Card>
        <CardHeader className="p-2.5 pb-1 sm:p-4 sm:pb-1.5 lg:p-5">
          <CardTitle className="text-xs sm:text-sm lg:text-[15px]">Profile Image</CardTitle>
        </CardHeader>
        <CardContent className="p-2.5 pt-0 sm:p-4 lg:p-5">
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between lg:gap-5">
            <div className="flex items-center gap-2 sm:gap-3 lg:gap-4">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#4CAF50] bg-[#1c1c1e] text-sm font-bold text-white shadow-lg sm:h-14 sm:w-14 lg:h-20 lg:w-20 lg:text-xl">
                {hasPhoto ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={photoUrl}
                    alt={user.full_name || user.username}
                    onError={() => setImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
              <div>
                <p className="font-display text-xs font-bold text-white sm:text-sm lg:text-base">
                  {user.full_name || user.username}
                </p>
                <p className="text-[10px] text-[#4CAF50] sm:text-xs">
                  {roleLabel(user.role)} · @{user.username}
                </p>
                <p className="mt-0.5 text-[10px] leading-snug text-muted sm:mt-1 sm:text-xs">
                  Upload a JPG, PNG, WebP, or GIF image (up to 5 MB) for your
                  account avatar.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void handleUploadPhoto(file);
                }}
              />
              <Button
                type="button"
                size="sm"
                className="h-7 px-2.5 text-[11px] sm:h-8"
                isLoading={uploadingImage}
                onClick={() => fileInputRef.current?.click()}
              >
                {hasPhoto ? "Change Profile Image" : "+ Add Profile Image"}
              </Button>
              {hasPhoto && (
                <Button
                  type="button"
                  size="sm"
                  className="h-7 px-2.5 text-[11px] sm:h-8"
                  variant="secondary"
                  isLoading={removingImage}
                  onClick={() => void handleRemovePhoto()}
                >
                  Remove Photo
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {isStoreStaff && (
        <Card>
          <CardHeader className="p-2.5 pb-1 sm:p-4 sm:pb-1.5 lg:p-5">
            <CardTitle className="text-xs sm:text-sm lg:text-[15px]">
              Supermarket Subscription
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 p-2.5 pt-0 text-[10px] leading-snug sm:space-y-2 sm:p-4 lg:p-5 lg:text-sm">
            {!subscriptionLoaded ? (
              <p className="text-muted">Checking subscription…</p>
            ) : !mySupermarket ? (
              <p className="text-muted">
                No supermarket is assigned to this account.
              </p>
            ) : (
              <>
                <p className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <Badge variant={subBadgeVariant}>{subStatusLabel}</Badge>
                  <span className="text-muted">{mySupermarket.name}</span>
                  {subStatus === "active" && subDaysLeft !== null && (
                    <span className="text-muted">
                      · {subDaysLeft} day(s) left
                    </span>
                  )}
                </p>
                <p>
                  <span className="text-muted">Subscription starts:</span>{" "}
                  <span className="font-medium text-foreground">
                    {subscriptionWindow.startAt
                      ? formatBusinessDateTime(subscriptionWindow.startAt)
                      : "Not set"}
                  </span>
                </p>
                <p>
                  <span className="text-muted">End of subscription:</span>{" "}
                  <span className="font-medium text-foreground">
                    {subscriptionWindow.endAt
                      ? formatBusinessDateTime(subscriptionWindow.endAt)
                      : "Not set"}
                  </span>
                </p>
                <p>
                  <span className="text-muted">End of bonus:</span>{" "}
                  <span className="font-medium text-foreground">
                    {subEffectiveEnd
                      ? formatBusinessDateTime(subEffectiveEnd)
                      : "Not set"}
                    {subscriptionWindow.bonusDays > 0
                      ? ` (+${subscriptionWindow.bonusDays} bonus day(s))`
                      : ""}
                  </span>
                </p>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:gap-4 lg:grid-cols-2 lg:gap-6">
        <Card>
          <CardHeader className="p-2.5 pb-1 sm:p-4 sm:pb-1.5 lg:p-5">
            <CardTitle className="text-xs sm:text-sm lg:text-[15px]">Personal Details</CardTitle>
          </CardHeader>
          <CardContent className="p-2.5 pt-0 sm:p-4 lg:p-5">
            <form onSubmit={handleSaveProfile} className="space-y-2 sm:space-y-3 lg:space-y-4">
              {profileError && (
                <div className="rounded-md border border-danger/20 bg-danger/10 p-2 text-[10px] text-danger sm:p-2.5 sm:text-xs lg:p-3 lg:text-sm">
                  {profileError}
                </div>
              )}
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[10px] font-medium sm:text-xs lg:text-sm">Full Name</label>
                <Input
                  value={fullName}
                  className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[10px] font-medium sm:text-xs lg:text-sm">Email</label>
                <Input
                  type="email"
                  value={email}
                  className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[10px] font-medium sm:text-xs lg:text-sm">Phone</label>
                <Input
                  value={phone}
                  className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[10px] font-medium sm:text-xs lg:text-sm">Address</label>
                <Input
                  value={address}
                  className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                className="h-8 px-3 text-xs sm:h-9 sm:px-4 sm:text-sm"
                isLoading={savingProfile}
              >
                Save Details
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-2.5 pb-1 sm:p-4 sm:pb-1.5 lg:p-5">
            <CardTitle className="text-xs sm:text-sm lg:text-[15px]">Change Password</CardTitle>
          </CardHeader>
          <CardContent className="p-2.5 pt-0 sm:p-4 lg:p-5">
            <form onSubmit={handleChangePassword} className="space-y-2 sm:space-y-3 lg:space-y-4">
              {passwordError && (
                <div className="rounded-md border border-danger/20 bg-danger/10 p-2 text-[10px] text-danger sm:p-2.5 sm:text-xs lg:p-3 lg:text-sm">
                  {passwordError}
                </div>
              )}
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[10px] font-medium sm:text-xs lg:text-sm">Current Password</label>
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[10px] font-medium sm:text-xs lg:text-sm">New Password</label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={8}
                  required
                />
              </div>
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[10px] font-medium sm:text-xs lg:text-sm">
                  Confirm New Password
                </label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={8}
                  required
                />
              </div>
              <Button
                type="submit"
                variant="secondary"
                className="h-8 px-3 text-xs sm:h-9 sm:px-4 sm:text-sm"
                isLoading={savingPassword}
              >
                Update Password
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-2.5 pb-1 sm:p-4 sm:pb-1.5 lg:p-5">
            <CardTitle className="text-xs sm:text-sm lg:text-[15px]">Device Notifications</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 p-2.5 pt-0 sm:space-y-2 sm:p-4 lg:space-y-3 lg:p-5">
            {pushStatus === null ? (
              <p className="text-[10px] leading-snug text-muted sm:text-xs lg:text-sm">
                Checking notification settings…
              </p>
            ) : !pushStatus.enabled ? (
              <p className="text-[10px] leading-snug text-muted sm:text-xs lg:text-sm">
                Device notifications aren't configured on this server yet.
                You'll still receive alerts in the notifications inbox.
              </p>
            ) : iosInstallNeeded ? (
              <p className="text-[10px] leading-snug text-muted sm:text-xs lg:text-sm">
                On iPhone, add this site to your Home Screen (Share → Add to
                Home Screen), then open it from there and tap Enable
                notifications.
              </p>
            ) : !isPushSupported() ? (
              <p className="text-[10px] leading-snug text-muted sm:text-xs lg:text-sm">
                This browser doesn't support device notifications. Open this
                site in Chrome, Edge, Firefox or Safari to enable them —
                alerts still appear in your notifications inbox.
              </p>
            ) : deviceSubscribed ? (
              <>
                <p className="text-[10px] leading-snug text-muted sm:text-xs lg:text-sm">
                  Enabled on this device — you'll receive instant alerts
                  here, even when this tab is closed.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-8 px-3 text-xs sm:h-9 sm:px-4 sm:text-sm"
                  isLoading={pushBusy}
                  onClick={() => void handleDisableNotifications()}
                >
                  Disable on this device
                </Button>
              </>
            ) : devicePermission === "denied" ? (
              <>
                <p className="text-[10px] leading-snug text-muted sm:text-xs lg:text-sm">
                  Notifications are blocked in this browser's settings. Allow
                  them in your browser's site settings, then tap Check again.
                </p>
                <Button
                  type="button"
                  className="h-8 px-3 text-xs sm:h-9 sm:px-4 sm:text-sm"
                  isLoading={pushBusy}
                  onClick={() => void handleEnableNotifications()}
                >
                  Check again
                </Button>
              </>
            ) : (
              <>
                <p className="text-[10px] leading-snug text-muted sm:text-xs lg:text-sm">
                  Get instant alerts on this device for low stock, pending
                  payments, and other important updates — even when this tab
                  is closed.
                </p>
                <Button
                  type="button"
                  className="h-8 px-3 text-xs sm:h-9 sm:px-4 sm:text-sm"
                  isLoading={pushBusy}
                  onClick={() => void handleEnableNotifications()}
                >
                  Enable notifications
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

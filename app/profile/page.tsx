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
import type { PushStatusResponse } from "@/types/api";
import { roleLabel } from "@/lib/auth/roles";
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
  const hasPhoto = Boolean(user.profile_image_available || user.profile_image_url) && !imgFailed;
  const photoUrl = user.profile_image_url
    ? `${user.profile_image_url}${imageBust ? `&b=${encodeURIComponent(imageBust)}` : ""}`
    : `/api/auth/me/image?u=${encodeURIComponent(user.id)}&b=${encodeURIComponent(imageBust || "1")}`;

  return (
    <div className="mx-auto max-w-[1040px] space-y-4 sm:space-y-6">
      <PageHeader
        title="My Profile"
        description={`@${user.username}${user.last_login ? ` · Last sign-in ${formatBusinessDateTime(user.last_login)}` : ""}`}
        actions={
          <>
            <Badge variant="default">{roleLabel(user.role)}</Badge>
            <Button size="sm" variant="secondary" onClick={() => void logout()}>
              Sign out
            </Button>
          </>
        }
      />

      {/* Profile Image Card */}
      <Card>
        <CardHeader className="p-4 pb-1.5 sm:p-5">
          <CardTitle className="text-sm sm:text-[15px]">Profile Image</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-5">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#4CAF50] bg-[#1c1c1e] text-base font-bold text-white shadow-lg sm:h-20 sm:w-20 sm:text-xl">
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
                <p className="font-display text-sm font-bold text-white sm:text-base">
                  {user.full_name || user.username}
                </p>
                <p className="text-xs text-[#4CAF50]">
                  {roleLabel(user.role)} · @{user.username}
                </p>
                <p className="mt-1 text-xs text-muted">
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
                isLoading={uploadingImage}
                onClick={() => fileInputRef.current?.click()}
              >
                {hasPhoto ? "Change Profile Image" : "+ Add Profile Image"}
              </Button>
              {hasPhoto && (
                <Button
                  type="button"
                  size="sm"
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

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="p-4 pb-1.5 sm:p-5">
            <CardTitle className="text-sm sm:text-[15px]">Personal Details</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-5">
            <form onSubmit={handleSaveProfile} className="space-y-3 sm:space-y-4">
              {profileError && (
                <div className="rounded-md border border-danger/20 bg-danger/10 p-2.5 text-xs text-danger sm:p-3 sm:text-sm">
                  {profileError}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-medium sm:text-sm">Full Name</label>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium sm:text-sm">Email</label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium sm:text-sm">Phone</label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium sm:text-sm">Address</label>
                <Input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
              <Button type="submit" isLoading={savingProfile}>
                Save Details
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1.5 sm:p-5">
            <CardTitle className="text-sm sm:text-[15px]">Change Password</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-5">
            <form onSubmit={handleChangePassword} className="space-y-3 sm:space-y-4">
              {passwordError && (
                <div className="rounded-md border border-danger/20 bg-danger/10 p-2.5 text-xs text-danger sm:p-3 sm:text-sm">
                  {passwordError}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-medium sm:text-sm">Current Password</label>
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium sm:text-sm">New Password</label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={8}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium sm:text-sm">
                  Confirm New Password
                </label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={8}
                  required
                />
              </div>
              <Button
                type="submit"
                variant="secondary"
                isLoading={savingPassword}
              >
                Update Password
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1.5 sm:p-5">
            <CardTitle className="text-sm sm:text-[15px]">Device Notifications</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-4 pt-0 sm:space-y-3 sm:p-5">
            {pushStatus === null ? (
              <p className="text-xs leading-snug text-muted sm:text-sm">
                Checking notification settings…
              </p>
            ) : !pushStatus.enabled ? (
              <p className="text-xs leading-snug text-muted sm:text-sm">
                Device notifications aren't configured on this server yet.
                You'll still receive alerts in the notifications inbox.
              </p>
            ) : iosInstallNeeded ? (
              <p className="text-xs leading-snug text-muted sm:text-sm">
                On iPhone, add this site to your Home Screen (Share → Add to
                Home Screen), then open it from there and tap Enable
                notifications.
              </p>
            ) : !isPushSupported() ? (
              <p className="text-xs leading-snug text-muted sm:text-sm">
                This browser doesn't support device notifications. Open this
                site in Chrome, Edge, Firefox or Safari to enable them —
                alerts still appear in your notifications inbox.
              </p>
            ) : deviceSubscribed ? (
              <>
                <p className="text-xs leading-snug text-muted sm:text-sm">
                  Enabled on this device — you'll receive instant alerts
                  here, even when this tab is closed.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  isLoading={pushBusy}
                  onClick={() => void handleDisableNotifications()}
                >
                  Disable on this device
                </Button>
              </>
            ) : devicePermission === "denied" ? (
              <>
                <p className="text-xs leading-snug text-muted sm:text-sm">
                  Notifications are blocked in this browser's settings. Allow
                  them in your browser's site settings, then tap Check again.
                </p>
                <Button
                  type="button"
                  isLoading={pushBusy}
                  onClick={() => void handleEnableNotifications()}
                >
                  Check again
                </Button>
              </>
            ) : (
              <>
                <p className="text-xs leading-snug text-muted sm:text-sm">
                  Get instant alerts on this device for low stock, pending
                  payments, and other important updates — even when this tab
                  is closed.
                </p>
                <Button
                  type="button"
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

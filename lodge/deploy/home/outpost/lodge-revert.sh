#!/bin/bash
# Put the Pi back the way it was before the North Pole Lodge makeover (the old Outpost app).
# Run on the Pi:  sudo bash ~/lodge-revert.sh   then reboot.
# Nothing from Outpost was deleted; this restores its configs and re-enables its service.
set -e
cp /etc/caddy/Caddyfile.outpost-backup /etc/caddy/Caddyfile
cp /etc/hostapd/hostapd.conf.outpost-backup /etc/hostapd/hostapd.conf
cp /etc/outpost-backup/dnsmasq-outpost.conf /etc/dnsmasq.d/outpost.conf
cp /etc/systemd/system/outpost-caddy.service.outpost-backup /etc/systemd/system/outpost-caddy.service
ln -sf /etc/systemd/system/outpost.service /etc/systemd/system/multi-user.target.wants/outpost.service
rm -f /etc/systemd/system/multi-user.target.wants/lodge-portal.service
rm -f /etc/cloud/cloud.cfg.d/99-northpole.cfg
cp /etc/outpost-backup/hosts.debian.tmpl /etc/cloud/templates/hosts.debian.tmpl
echo outpost > /etc/hostname
sed -i 's/northpole/outpost/g' /etc/hosts
sed -i 's/^hostname: northpole/hostname: outpost/' /boot/firmware/user-data 2>/dev/null || true
systemctl daemon-reload
echo "Outpost restored. Reboot to apply:  sudo reboot"

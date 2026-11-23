# Panduan Pengujian Manual dari Jetson Nano

Dokumen ini berisi panduan pengujian dari Jetson Nano ke broker MQTT di PC (`10.178.10.1`) agar status dan progress inspeksi terupdate secara realtime di dashboard:  
👉 **http://localhost:8082/petani/screenhouse/90**

---

## Langkah 0: Reset Database Inspeksi (Terminal PC)

Jalankan perintah ini di terminal PC/WSL untuk membersihkan database dari pengujian sebelumnya:

```bash
docker exec screenhouse-postgres-monitoring psql -U postgres -d screenhouse_monitoring -c \
  "DELETE FROM tray_inspections; DELETE FROM robot_mission_events; DELETE FROM robot_missions; DELETE FROM actuation_events WHERE screenhouse_id = 90;"
```

---

## Langkah 1: Trigger Misi Baru via cURL (Terminal PC)

Trigger misi baru untuk Screenhouse 90:

```bash
TOKEN=$(docker exec screenhouse-collector node -e "console.log(require('jsonwebtoken').sign({ id: 1, role: 'petani', name: 'Pak Eko' }, 'supersecret', { expiresIn: '1d' }));")

curl -X POST "http://localhost:8082/api/missions/screenhouse/90" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"trays":[1,2,3,4]}'
```

Catat nilai `mission_code` pada respons cURL (contoh: `"mission_code":"M20261118-101358"`).

---

## Langkah 2: Update Progress dari Terminal Jetson Nano

> ⚠️ **Catatan Penting Format Payload:**
> 1. Field **`seq`** wajib disertakan (berisi angka urut naik `1, 2, 3, ...`) agar backend tidak mendrop pesan status.
> 2. Field **`tray_id`** wajib digunakan (bukan `t_idx`) dan **`label`** bernilai `"BAGUS"` atau `"TIDAK_BAGUS"` agar firmware sink node (RW612) tidak mendrop pesan hasil tray.

Buka terminal di **Jetson Nano**, lalu set IP broker dan Kode Misi:

```bash
export BROKER_IP="10.178.10.1"
export M_ID="M20261118-101358"
```
*(Sesuaikan nilai `M_ID` dengan kode misi yang didapat dari Langkah 1)*

Jalankan perintah `mosquitto_pub` berikut secara berurutan:

---

### 1. Robot Konfirmasi Terima Misi (`ACCEPTED`)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/status" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"st\":\"ACCEPTED\",\"seq\":1,\"bat\":98,\"ts\":$(date +%s)}"
```
*Status UI: Misi diterima robot.*

---

### 2. Robot Menuju Tray 1 (`IN_PROGRESS`, 10%)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/status" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"st\":\"IN_PROGRESS\",\"cur_tray\":1,\"pct\":10,\"seq\":2,\"bat\":96,\"ts\":$(date +%s)}"
```
*Status UI: Tray aktif = Tray 1, Progress = 10%.*

---

### 3. Kirim Hasil Deteksi Tray 1 (`BAGUS`)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/result" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"tray_id\":1,\"label\":\"BAGUS\",\"seq\":3,\"healthy\":24,\"unhealthy\":1,\"empty\":0,\"pest\":0,\"conf\":0.96,\"ts\":$(date +%s)}"
```
*Status UI: Kartu Tray 1 terisi (24 sehat, 1 tidak sehat).*

---

### 4. Robot Menuju Tray 2 (`IN_PROGRESS`, 35%)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/status" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"st\":\"IN_PROGRESS\",\"cur_tray\":2,\"pct\":35,\"seq\":4,\"bat\":94,\"ts\":$(date +%s)}"
```
*Status UI: Tray aktif = Tray 2, Progress = 35%.*

---

### 5. Kirim Hasil Deteksi Tray 2 (`BAGUS`)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/result" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"tray_id\":2,\"label\":\"BAGUS\",\"seq\":5,\"healthy\":25,\"unhealthy\":0,\"empty\":0,\"pest\":0,\"conf\":0.98,\"ts\":$(date +%s)}"
```
*Status UI: Kartu Tray 2 terisi (25 sehat).*

---

### 6. Robot Menuju Tray 3 (`IN_PROGRESS`, 60%)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/status" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"st\":\"IN_PROGRESS\",\"cur_tray\":3,\"pct\":60,\"seq\":6,\"bat\":91,\"ts\":$(date +%s)}"
```
*Status UI: Tray aktif = Tray 3, Progress = 60%.*

---

### 7. Kirim Hasil Deteksi Tray 3 (`TIDAK_BAGUS`)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/result" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"tray_id\":3,\"label\":\"TIDAK_BAGUS\",\"seq\":7,\"healthy\":14,\"unhealthy\":8,\"empty\":3,\"pest\":2,\"conf\":0.91,\"ts\":$(date +%s)}"
```
*Status UI: Kartu Tray 3 terisi peringatan (14 sehat, 8 tidak sehat, 2 hama).*

---

### 8. Robot Menuju Tray 4 (`IN_PROGRESS`, 85%)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/status" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"st\":\"IN_PROGRESS\",\"cur_tray\":4,\"pct\":85,\"seq\":8,\"bat\":89,\"ts\":$(date +%s)}"
```
*Status UI: Tray aktif = Tray 4, Progress = 85%.*

---

### 9. Kirim Hasil Deteksi Tray 4 (`BAGUS`)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/result" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"tray_id\":4,\"label\":\"BAGUS\",\"seq\":9,\"healthy\":23,\"unhealthy\":2,\"empty\":0,\"pest\":0,\"conf\":0.95,\"ts\":$(date +%s)}"
```
*Status UI: Kartu Tray 4 terisi (23 sehat).*

---

### 10. Robot Menyelesaikan Misi (`COMPLETED`, 100%)
```bash
mosquitto_pub -h $BROKER_IP -t "gh01/agent/mission/status" -m "{\"m_id\":\"$M_ID\",\"r_id\":\"RB01\",\"st\":\"COMPLETED\",\"cur_tray\":null,\"pct\":100,\"seq\":10,\"bat\":87,\"ts\":$(date +%s)}"
```
*Status UI: Misi COMPLETED / Selesai (Progress 100%).*

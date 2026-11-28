"""ดับเบิลคลิกไฟล์นี้เมื่อต้องการกลับไปใช้เวอร์ชันก่อนหน้า (ปิดโปรแกรมก่อน)"""
import recovery

if __name__ == "__main__":
    if recovery.offer_restore(recovery.ROOT, "กู้คืนเวอร์ชันก่อนหน้า"):
        recovery.message("กู้คืนแล้ว เปิด start.bat ได้เลย", 0x40)

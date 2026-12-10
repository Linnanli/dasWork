FROM eclipse-temurin:21-jre
WORKDIR /app
COPY backend/ruoyi-admin/target/ruoyi-admin.jar /app/app.jar
RUN java -Djarmode=tools -jar /app/app.jar extract --destination /app/extracted
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/extracted/app.jar"]
